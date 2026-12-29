# Day 18: CRDs, Operators & GitOps Fundamentals — Reading Custom YAML in Real Projects

**CKA Exam Domain:** Cluster Architecture, Installation & Configuration (25%)  
**Online Order System Focus:** Managing `order-tls-cert` (`cert-manager`), `customer-db-pg` (Postgres Operator), and `order-system-app` (Argo CD GitOps) inside `order-system`.

---

## Section A: Before You Read — Plain-English Keywords

Before we inspect custom YAML objects, let us define every CRD, Operator, and GitOps term in plain English.

| Keyword | Plain-English Meaning |
|---|---|
| **CRD (CustomResourceDefinition)** | A blueprint you install into Kubernetes to teach `kube-apiserver` a brand-new `kind` of object—such as `Certificate` or `Application`. |
| **CR (Custom Resource)** | An actual YAML object created from a CRD (for example, `kind: Certificate`, `metadata.name: order-tls-cert-req`). |
| **Operator** | A custom **Controller** paired with CRDs. It watches your Custom Resources 24/7 and automates human tasks like renewing TLS certs or failing over Postgres. |
| **Reconciliation (Operator Loop)** | The Operator's continuous loop (*Observe CR -> Compare with Reality -> Fix*)—the exact same pattern built-in Deployments use, applied to specialized software. |
| **cert-manager** | A popular Kubernetes Operator that reads `Certificate` CRs, talks to a Certificate Authority, and automatically creates and renews TLS `Secrets`. |
| **Issuer / ClusterIssuer** | A `cert-manager` CR that defines *who* signs your TLS certificates (a private CA, Let's Encrypt, or Vault). `Issuer` is namespaced; `ClusterIssuer` is cluster-wide. |
| **Database Operator (e.g., CloudNativePG)** | An Operator that turns a short `Cluster` CR into StatefulSets, PVCs, backups, and automated primary-replica failover for PostgreSQL. |
| **GitOps** | A workflow where a **Git repository** is the single source of truth for your cluster. Humans never run `kubectl apply` in production; a GitOps agent syncs Git automatically. |
| **Argo CD / Flux** | The two most popular GitOps Operators. They watch a Git repo and push any merged YAML changes into your Kubernetes namespaces. |
| **Sync & Drift** | **Sync** means making the cluster match Git. **Drift** happens when someone manually edits the cluster with `kubectl edit`, causing it to differ from Git. |
| **Self-Heal (`selfHeal: true`)** | An Argo CD setting that automatically reverts manual `kubectl` changes so the cluster always matches Git. |
| **Prune (`prune: true`)** | An Argo CD setting that automatically deletes Kubernetes objects from the cluster when their YAML file is deleted from Git. |

---

## Section B: The Big Picture & Everyday Analogy

Built-in Kubernetes objects—like `Deployment`, `Service`, and `Secret`—are great for stateless web apps. However, running a real **Online Order System** requires things Kubernetes does not understand out of the box:

- Automatically renewing HTTPS certificates (`order-tls-cert`) before they expire at 2:00 AM
- Safely upgrading and backing up a 3-node PostgreSQL database (`customer-db-pg`)
- Ensuring every change in `order-system` is reviewed in Git before touching production

To understand CRDs, Operators, and GitOps, picture **installing new apps on a smartphone**:

1. **A CRD is teaching Kubernetes a new vocabulary word.** Out of the box, Kubernetes only knows words like `Pod` and `Service`. Installing the `cert-manager` CRD teaches `kube-apiserver` the new word `Certificate`—including which fields are valid (`spec.secretName`, `spec.dnsNames`).
2. **An Operator is an automated specialist on staff.** A CRD alone is just a form; without an Operator running, nothing happens when you submit it. The `cert-manager` Operator watches for new `Certificate` forms, calls the Certificate Authority, and drops the finished TLS certificate into a standard Kubernetes `Secret` (`order-tls-cert`).
3. **GitOps (Argo CD) is an autopilot robot holding your Git binder.** Instead of engineers logging into production with `kubectl apply`, Argo CD watches your Git repository (`main` branch). If someone merges a pull request changing `replicas: 2` to `replicas: 4`, Argo CD applies it. If someone panics and runs `kubectl scale` manually (`drift`), Argo CD's `selfHeal` quietly puts it back to match Git.

---

## Section C: Deep-Dive Textbook Walkthrough

Let us trace how to read **any** unfamiliar CRD or Operator YAML in a real repository, even if you have never seen that tool before.

### 1. Reading & Inspecting a `CustomResourceDefinition` (`apiextensions.k8s.io/v1`)
Before you can create any Custom Resource, a **`CustomResourceDefinition` (CRD)** must be installed in the cluster. On the CKA exam, you often need to inspect an existing CRD or write a simple one yourself. Every modern CRD uses `apiVersion: apiextensions.k8s.io/v1` and has four key fields under `spec`:

- **`spec.group`**: The custom API group (for example, `cert-manager.io` or `ecommerce.example.com`).
- **`spec.scope`**: Either `Namespaced` (lives inside namespaces like `order-system`) or `Cluster` (cluster-wide, like `ClusterIssuer` or `Node`).
- **`spec.names`**: Tells `kubectl` the `plural` (`certificates`), `singular` (`certificate`), `kind` (`Certificate`), and optional `shortNames` (`cert`).
- **`spec.versions`**: Lists served API versions (`v1`), which one is saved in `etcd` (`storage: true`), and the `schema.openAPIV3Schema` rules that validate every field.

To discover and read any installed CRD on the exam without guessing, use three built-in commands:

```bash
kubectl get crd                                    # List all installed CRDs
kubectl api-resources --api-group=cert-manager.io  # Check shortnames & scope
kubectl explain certificate.spec                   # Read OpenAPI schema offline
```

### 2. How to Read Any Custom Resource in 30 Seconds
When you open a project and see an unfamiliar `kind:` like `Certificate`, `Cluster`, or `Application`, always look at the **top four lines** first:

1. **`apiVersion`:** Tells you *who owns* this object (for example, `cert-manager.io/v1` or `argoproj.io/v1alpha1`). Built-in Kubernetes objects use `v1`, `apps/v1`, or `networking.k8s.io/v1`.
2. **`kind`:** The custom resource type (`Certificate`, `Cluster`, `Application`).
3. **`metadata.namespace`:** Where the CR lives. Watch out: <mark class="attn-highlight">Argo CD `Application` CRs usually live in `argocd`</mark>, while their `spec.destination.namespace` points to `order-system`!
4. **`kubectl explain`:** On the CKA exam or at work, `kubectl explain certificate.spec` reads the CRD schema directly from `kube-apiserver` and prints every valid field!

### 3. Tracing `cert-manager` & Operator Reconciliation Loops
An Operator runs a continuous **reconciliation loop**: it watches `kube-apiserver` for changes to its Custom Resources, compares the desired `spec` against real cluster state, creates or updates underlying built-in objects (`Secret`, `Pod`, `PVC`), and writes progress back into the CR's `.status.conditions`.

Our Online Order System's Ingress gateway needs an HTTPS certificate for `orders.example.com`. Instead of manually running `openssl` every 90 days, we create two CRs in `order-system`:

- An **`Issuer`** (`order-ca-issuer`) that holds the signing configuration.
- A **`Certificate`** (`order-tls-cert-req`) that references `issuerRef.name: order-ca-issuer` and declares `secretName: order-tls-cert`.

Once applied, the `cert-manager` Operator reconciles the CR, creates a standard `v1/Secret` named `order-tls-cert` in `order-system`, and sets `Ready: True` in `status`. Your Ingress or Gateway simply mounts `order-tls-cert`—it does not even need to know `cert-manager` exists!

### 4. Tracing a Database Operator (`postgresql.cnpg.io/v1`)
Running PostgreSQL manually with raw Deployments risks data corruption. With a Postgres Operator like CloudNativePG, you write one `Cluster` CR (`customer-db-pg`) specifying `instances: 3` and `storage.size: 10Gi`. Behind the scenes, the Operator creates 3 Pods (1 primary + 2 streaming replicas), 3 PVCs, and read/write Services—and automatically promotes a replica if the primary node crashes.

### 5. Tracing GitOps with Argo CD (`argoproj.io/v1alpha1`)
Traditional CI/CD uses a **push model** (a CI pipeline holds cluster admin credentials and runs `kubectl apply`). **GitOps** flips this to a **pull model**: an in-cluster agent (Argo CD or Flux) pulls signed manifests from Git and reconciles the cluster continuously.

An Argo CD `Application` CR connects **Source** (your Git repo, branch, and folder path) to **Destination** (your cluster URL and `order-system` namespace). Two `syncPolicy.automated` flags are critical in production:

- `prune: true`: Deletes orphaned resources from `order-system` when removed from Git.
- `selfHeal: true`: Reverts manual `kubectl` edits (`drift`) automatically.
- `syncOptions: [CreateNamespace=true]`: Creates `order-system` automatically if it does not yet exist.

**Argo CD vs. Flux (Quick Comparison):** Both follow the GitOps pull model, but **Argo CD** centers on a single `Application` CR with a built-in web UI and CLI (`argocd`), whereas **Flux** is modular and controller-only (splitting source sync into `GitRepository` CRs and apply steps into `Kustomization` or `HelmRelease` CRs with no default web UI).

<div class="callout-interview">
<strong>Hire-Ready Interview Signal:</strong> If an interviewer asks <em>"How do you debug a Custom Resource like a cert-manager <code>Certificate</code> that isn't working?"</em>, answer: First run <code>kubectl describe certificate order-tls-cert-req -n order-system</code> to read its <code>Status.Conditions</code> and Events; next check the Operator's own controller Pod logs (for example, in namespace <code>cert-manager</code>); finally inspect the CRD schema with <code>kubectl get crd</code> and <code>kubectl explain</code>.
</div>

---

## Section D: Multi-File Code Walkthrough & Connection Map

Let us inspect four real-world Custom Resource files inside `labs/day-18/working/`. Notice how clean and readable custom YAML is once you know the pattern.

### File 1: `00-order-ca-issuer.yaml`
```yaml
apiVersion: cert-manager.io/v1        # Custom API group from cert-manager CRD
kind: Issuer                          # Namespaced certificate signer
metadata:
  name: order-ca-issuer               # [LINK A] Referenced by Certificate
  namespace: order-system             # [LINK D] Must match Certificate namespace
spec:
  selfSigned: {}                      # Simple self-signed issuer for lab/dev
```

### File 2: `01-order-tls-cert.yaml`
```yaml
apiVersion: cert-manager.io/v1
kind: Certificate
metadata:
  name: order-tls-cert-req
  namespace: order-system             # [LINK D]
spec:
  secretName: order-tls-cert          # [LINK B] Operator creates this Secret!
  duration: 2160h                     # 90 days validity
  renewBefore: 360h                   # Auto-renew 15 days before expiry
  dnsNames:
    - orders.example.com
  issuerRef:
    name: order-ca-issuer             # [LINK A] Must match Issuer metadata.name
    kind: Issuer
```

### File 3: `02-customer-db-pg.yaml`
```yaml
apiVersion: postgresql.cnpg.io/v1     # Custom API group from Postgres Operator
kind: Cluster
metadata:
  name: customer-db-pg
  namespace: order-system             # [LINK D]
spec:
  instances: 3                        # 1 primary + 2 standby replicas
  storage:
    size: 10Gi                        # Operator provisions 3x 10Gi PVCs
```

### File 4: `03-argocd-order-app.yaml`
```yaml
apiVersion: argoproj.io/v1alpha1      # Custom API group from Argo CD CRD
kind: Application
metadata:
  name: order-system-app
  namespace: argocd                   # Argo CD CRs live in argocd namespace!
spec:
  project: default
  source:
    repoURL: https://github.com/example/order-system-gitops.git
    targetRevision: main
    path: k8s/order-system            # Folder in Git holding order-system YAML
  destination:
    server: https://kubernetes.default.svc
    namespace: order-system           # [LINK C] Target namespace for synced YAML
  syncPolicy:
    automated:
      prune: true                     # Delete cluster objects removed from Git
      selfHeal: true                  # Revert manual kubectl drift automatically
    syncOptions:
      - CreateNamespace=true          # Auto-create order-system if missing
```

### The 4 File-Connection Chains Map

Trace how CRDs, Operators, generated Secrets, and GitOps connect:

```text
[Git Repo: k8s/order-system]
        |
        +==[LINK C]==>  [03-argocd-order-app.yaml] (in namespace: argocd)
                              |  destination.namespace: order-system
                              v
                        [Namespace: order-system] [LINK D]
                              |
        +---------------------+---------------------+
        |                                           |
        v                                           v
[00-order-ca-issuer.yaml]                 [02-customer-db-pg.yaml]
  kind: Issuer (order-ca-issuer)            kind: Cluster (customer-db-pg)
        ^                                   -> Postgres Operator creates
        | [LINK A]                             3 Pods + 3 PVCs + Services
        |
[01-order-tls-cert.yaml]
  issuerRef.name: order-ca-issuer
  secretName: order-tls-cert    ==[LINK B]==>  [v1/Secret: order-tls-cert]
                                               (Mounted by Ingress / Gateway)
```

---

## Section E: "Review the AI's Code" Audit Challenge

An AI assistant generated `labs/day-18/ai-audit-broken/crds-gitops-ai.yaml` to set up `order-tls-cert` and the Argo CD `Application` for `order-system`. **Find 3 production bugs before reading the Answer Key.**

```yaml
apiVersion: cert-manager.io/v1
kind: Certificate
metadata:
  name: order-tls-cert-req
  namespace: order-system
spec:
  secretName: order-tls-cert
  dnsNames:
    - orders.example.com
  issuerRef:
    name: order-ca-issuer
    kind: ClusterIssuer
---
apiVersion: argoproj.io/v1alpha1
kind: Application
metadata:
  name: order-system-app
  namespace: order-system
spec:
  project: default
  source:
    repoURL: https://github.com/example/order-system-gitops.git
    targetRevision: HEAD
    path: k8s/order-system
  destination:
    server: https://kubernetes.default.svc
    namespace: default
```

### Audit Answer Key (3 Production Bugs Caught)

1. **Bug 1 — <mark class="attn-highlight">`issuerRef.kind: ClusterIssuer` Mismatch</mark>:**
   - **Where:** `Certificate.spec.issuerRef.kind: ClusterIssuer`.
   - **Why it breaks production:** Our `order-ca-issuer` in `order-system` is a namespaced `Issuer`, not a `ClusterIssuer`. `cert-manager` looks for a cluster-wide `ClusterIssuer` named `order-ca-issuer`, finds nothing, and `order-tls-cert-req` stays `Ready: False` forever—breaking HTTPS!
   - **How to fix it:** Change `issuerRef.kind` to `Issuer`.

2. **Bug 2 — Argo CD `Application` Placed in `order-system` Instead of `argocd`:**
   - **Where:** `Application.metadata.namespace: order-system`.
   - **Why it breaks production:** By default, the Argo CD controller only watches `Application` CRs inside the `argocd` namespace. Putting the `Application` in `order-system` means Argo CD **completely ignores it** and never syncs anything.
   - **How to fix it:** Set `Application.metadata.namespace: argocd`.

3. **Bug 3 — Wrong `destination.namespace` (`default`) and Missing `syncPolicy.automated`:**
   - **Where:** `Application.spec.destination.namespace: default` and no `syncPolicy`.
   - **Why it breaks production:** Syncing `order-system` manifests into `default` deploys apps into the wrong namespace, and without `syncPolicy.automated` (`prune: true`, `selfHeal: true`), Argo CD will not auto-sync Git merges or heal drift.
   - **How to fix it:** Set `destination.namespace: order-system` and add `syncPolicy.automated`.

---

## Section F: CKA Exam Speed & Inspection Toolkit

The CKA exam frequently asks you to list CRDs, inspect custom fields with `kubectl explain`, or check Operator status without memorizing third-party docs.

### Fast CRD, Operator & GitOps Inspection Commands

| Goal | Command |
|---|---|
| List all CRDs installed in the cluster | `kubectl get crd` |
| List all API resources (built-in + CRDs) & scope | `kubectl api-resources` (or `--api-group=cert-manager.io`) |
| Filter CRDs for a specific Operator | `kubectl get crd \| grep -E "cert-manager\|cnpg\|argoproj"` |
| Read the schema of any CRD offline on the exam | `kubectl explain certificate.spec` |
| Recursively view all fields of a CRD | `kubectl explain certificate.spec --recursive` |
| Check why a Custom Resource is stuck | `kubectl describe certificate order-tls-cert-req -n order-system` |
| Check Operator controller logs | `kubectl logs -n cert-manager deploy/cert-manager` |
| List all Argo CD Applications | `kubectl get applications -n argocd` |
| Check if a CRD object exists across all namespaces | `kubectl get certificates -A` |

### Fast CRD Inspection Shortcut

```bash
# 1. Count all CRDs in the cluster and save to a file (classic CKA task!)
kubectl get crd --no-headers | wc -l

# 2. List only cert-manager CRDs
kubectl get crd -o name | grep cert-manager.io

# 3. Inspect a CRD's served API versions and scope (Namespaced vs Cluster)
kubectl get crd certificates.cert-manager.io -o jsonpath='{.spec.scope}{"\n"}'
```

---

## Section G: End-of-Day CKA Practice Exam Questions (2 Tasks)

Complete both tasks in your practice cluster before checking the solutions.

### Task 1: Create & Inspect a CustomResourceDefinition (CRD) (Target: 7 Minutes)
- **Context:** Practice creating and inspecting a CRD directly (no third-party Operator install needed).
- **Requirements:**
  1. Create a `CustomResourceDefinition` named `orders.ecommerce.example.com` (group: `ecommerce.example.com`, scope: `Namespaced`, plural: `orders`, singular: `order`, kind: `Order`, version: `v1`, served: `true`, storage: `true`) with an OpenAPI v3 schema allowing `spec.item` (string) and `spec.quantity` (integer).
  2. Verify `kubectl api-resources` lists `orders` and `kubectl explain order.spec` shows `item` and `quantity`.
  3. Create an `Order` Custom Resource named `sample-order` inside namespace `order-system` with `item: "laptop"` and `quantity: 2`.

### Task 2: Cluster CRD Inventory & Scope Audit (Target: 5 Minutes)
- **Context:** General cluster inspection.
- **Requirements:**
  1. List all `CustomResourceDefinitions` currently installed in your cluster and save their names (one per line, no header) to `/tmp/all-crds.txt`.
  2. Find the `scope` (`Namespaced` or `Cluster`) of `orders.ecommerce.example.com` and save it to `/tmp/order-crd-scope.txt`.
  3. Explain in `/tmp/operator-note.txt` (1 sentence) why creating an `Order` CR alone does not start any Pods unless an Operator is running.

---

### Solution & Verification

<div class="callout-solution">
<strong>Task 1 Solution & Verification:</strong>

```bash
cat <<'EOF' | kubectl apply -f -
apiVersion: apiextensions.k8s.io/v1
kind: CustomResourceDefinition
metadata:
  name: orders.ecommerce.example.com
spec:
  group: ecommerce.example.com
  scope: Namespaced
  names:
    plural: orders
    singular: order
    kind: Order
  versions:
    - name: v1
      served: true
      storage: true
      schema:
        openAPIV3Schema:
          type: object
          properties:
            spec:
              type: object
              properties:
                item:
                  type: string
                quantity:
                  type: integer
EOF

kubectl create ns order-system --dry-run=client -o yaml | kubectl apply -f -
cat <<'EOF' | kubectl apply -f -
apiVersion: ecommerce.example.com/v1
kind: Order
metadata:
  name: sample-order
  namespace: order-system
spec:
  item: "laptop"
  quantity: 2
EOF

# Verification
kubectl explain order.spec
kubectl get orders -n order-system
```
</div>

<div class="callout-solution">
<strong>Task 2 Solution & Verification:</strong>

```bash
# 1. Save all CRD names
kubectl get crd -o custom-columns=NAME:.metadata.name --no-headers > /tmp/all-crds.txt
cat /tmp/all-crds.txt

# 2. Save scope of orders.ecommerce.example.com
kubectl get crd orders.ecommerce.example.com \
  -o jsonpath='{.spec.scope}{"\n"}' > /tmp/order-crd-scope.txt
cat /tmp/order-crd-scope.txt
# Expected: Namespaced

# 3. Record Operator note
cat <<'EOF' > /tmp/operator-note.txt
A CRD only defines the API schema in etcd; an Operator controller must
run to reconcile the CR into Pods or actions.
EOF
```
</div>
