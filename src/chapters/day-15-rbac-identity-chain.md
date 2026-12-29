# Day 15: RBAC Security Chain — ServiceAccounts, Roles, Kubeconfig & CSRs

**CKA Exam Domain:** Cluster Architecture, Installation & Configuration (25%) / Workloads & Scheduling  
**Online Order System Focus:** Giving `ecommerce-sa`, `cybercheck-sa`, and `shipping-sa` separate identities inside `order-system` so only `cybercheck` can read `cc-api-creds`, and onboarding human engineers with `CertificateSigningRequest` (CSR) certificates and `kubeconfig` contexts.

---

## Section A: Before You Read — Plain-English Keywords

Before we trace a single permission check, let us define every RBAC term you will see in this chapter in plain English.

| Keyword | Plain-English Meaning |
|---|---|
| **Authentication (AuthN)** | Answering the question: *"Who are you?"* Kubernetes checks your certificate, token, or ServiceAccount identity before letting you in. |
| **Authorization (AuthZ)** | Answering the question: *"What are you allowed to do?"* Even after you prove who you are, Kubernetes checks whether you can read Secrets or create Pods. |
| **RBAC (Role-Based Access Control)** | The built-in Kubernetes permission system. Instead of giving permissions directly to a user or Pod, you put permissions in a Role and attach that Role with a Binding. |
| **ServiceAccount (SA)** | A Kubernetes identity created for a **Pod** (an application), not for a human. Every Pod runs as some ServiceAccount, even if you do not name one. |
| **default ServiceAccount** | The automatic ServiceAccount created inside every namespace. If a Pod does not set `serviceAccountName`, it gets `default`. |
| **Role** | A list of allowed actions (`verbs`) on specific Kubernetes objects (`resources`) inside **one single namespace** (such as `order-system`). |
| **ClusterRole** | A list of allowed actions (`verbs`) that works **across the entire cluster**, or for cluster-wide objects like Nodes and PersistentVolumes. |
| **RoleBinding** | The glue that connects a **Subject** (a user, group, or ServiceAccount) to a **Role** (or a **ClusterRole**) inside **one namespace**. |
| **ClusterRoleBinding** | The glue that connects a **Subject** to a **ClusterRole** across **every namespace** in the entire cluster. |
| **Subject** | The "who" inside a Binding: a `User`, a `Group`, or a `ServiceAccount`. |
| **Verb** | The action you want to allow, such as `get`, `list`, `watch`, `create`, `update`, `patch`, or `delete`. |
| **apiGroup** | The folder name in the Kubernetes API where a resource lives. Core resources (`pods`, `services`, `secrets`) use `""` (empty string); Deployments live in `"apps"`. |
| **resourceNames** | An optional allowlist inside a Role rule that restricts access to **one exact object name** (for example, only the Secret named `cc-api-creds`). |
| **Least Privilege** | Giving each app only the exact permissions it needs to do its job—and nothing extra. |
| **Kubeconfig (`~/.kube/config`)** | The YAML file `kubectl` reads to know **which cluster** to connect to, **which user** identity to present, and which **context** is currently active. |
| **Context** | A named shortcut inside `kubeconfig` that pairs one **Cluster**, one **User**, and an optional default **Namespace** (for example, `alice@order-prod`). |
| **Certificate Signing Request (`CSR`)** | A `certificates.k8s.io/v1` Kubernetes object used to ask the cluster's Certificate Authority (CA) to sign a new client TLS certificate for a human user or tool. |
| **`kubectl certificate approve`** | The cluster-admin command that signs an incoming `CertificateSigningRequest` so the user can download their `.crt` file and authenticate to `kube-apiserver`. |
| **kubectl auth can-i** | A built-in test command that asks `kube-apiserver`: *"Would this user or ServiceAccount be allowed to perform this action?"* |

---

## Section B: The Big Picture & Everyday Analogy

When you run `kubectl` from your laptop, you use a human identity stored in `~/.kube/config`. Inside the cluster, however, our **Online Order System** apps (`ecommerce`, `cybercheck`, and `shipping`) also talk to `kube-apiserver` or read cluster resources.

By default, Kubernetes is **deny-all**: if no RBAC rule explicitly allows an action, `kube-apiserver` rejects it with `403 Forbidden`. However, teams often ruin that safety by taking shortcuts—like letting every Pod share the `default` ServiceAccount or handing out `cluster-admin` permissions so things "just work."

To understand how RBAC works without any confusion, picture **an office building with keycards and job badges**:

1. **A ServiceAccount is your employee ID badge.** When the `cybercheck` Pod starts, Kubernetes hands it the `cybercheck-sa` badge. Meanwhile, `ecommerce` gets `ecommerce-sa`, and `shipping` gets `shipping-sa`. They never share one badge.
2. **A Role is a list of doors a job title can open inside one floor.** Imagine a Role on Floor `order-system` called `cybercheck-secret-reader`. Its rulebook says: *"May unlock (`get`) ONLY the vault drawer named `cc-api-creds`."* Notice it does not grant access to `inventory-db` passwords or `shipping` configs.
3. **A RoleBinding is the HR form linking the badge to the job title.** Having a badge (`ServiceAccount`) does nothing by itself. Having a job description (`Role`) does nothing by itself. Only when HR signs the `RoleBinding` does the `cybercheck-sa` badge actually unlock the `cc-api-creds` vault drawer.
4. **A ClusterRole + ClusterRoleBinding is a master key for the whole building.** You only hand out master keys to cluster-wide tools like monitoring agents or Node inspectors—never to a payment-processing Pod.
5. **A CSR + Kubeconfig Context is onboarding a new human engineer.** Kubernetes does not store human users in a database (`kind: User` does not exist in `etcd`). Instead, when engineer `alice` joins the team, she submits a signed badge request (**`CertificateSigningRequest`**), the admin approves it (`kubectl certificate approve`), and `alice` puts her cluster address, signed badge, and `order-system` floor into her wallet (**`kubeconfig` context**).

In our **Online Order System**, if an attacker finds a bug in `ecommerce` or `shipping`, separate ServiceAccounts and least-privilege Roles ensure they still cannot read `cc-api-creds` (our credit card processor API key).

---

## Section C: Deep-Dive Textbook Walkthrough

Let us trace how `kube-apiserver` evaluates RBAC from start to finish, and how the four building blocks fit together in YAML.

### 1. ServiceAccounts: Pod Identity Inside `order-system`
Every namespace starts with a `default` ServiceAccount. If you deploy a Pod without setting `spec.serviceAccountName`, Kubernetes assigns `default` and mounts a short-lived JWT token inside the container at `/var/run/secrets/kubernetes.io/serviceaccount/token`.

In production, sharing `default` across `ecommerce`, `cybercheck`, and `shipping` is a classic mistake: any permission you grant to `default` immediately applies to **all three** services. Instead, we create three dedicated ServiceAccounts in `order-system`:

- `ecommerce-sa` for the `ecommerce` ("Process Order") Deployment
- `cybercheck-sa` for the `cybercheck` ("Credit Card Check") Deployment
- `shipping-sa` for the `shipping` ("Fulfill & Ship") Deployment

If a Pod does not need to call the Kubernetes API at all (for example, a static web frontend), set `automountServiceAccountToken: false` on the Pod spec or ServiceAccount so no token file is even mounted inside the container.

### 2. Roles vs. ClusterRoles: Where Permissions Live
A **`Role`** is always namespaced. It can only grant permissions inside its own `metadata.namespace` (here, `order-system`). Every rule inside `rules:` has three required parts (plus one optional lock):

- `apiGroups`: Which API group owns the resource. Core v1 objects (`pods`, `services`, `configmaps`, `secrets`) belong to `""` (an empty string). `deployments` belong to `"apps"`.
- `resources`: Plural lowercase names, such as `["secrets"]` or `["pods", "pods/log"]`.
- `verbs`: What actions are allowed, such as `["get"]`, `["list"]`, `["watch"]`, `["create"]`, `["delete"]`.
- `resourceNames` *(optional)*: Restricts `get`, `update`, `patch`, and `delete` to **exact object names**, like `["cc-api-creds"]`.

**Critical Security Trap:** <mark class="attn-highlight">Never combine `list` or `watch` with `resourceNames`</mark> expecting Kubernetes to filter the list! In Kubernetes RBAC, `list` and `watch` **deny** requests when `resourceNames` is set (RBAC cannot filter list/watch by object name)—and if you omit `resourceNames`, `list` on `secrets` lets a Pod read **every Secret in the namespace** in one API call. For `cybercheck-sa`, grant **only** `verbs: ["get"]` with `resourceNames: ["cc-api-creds"]`.

**Kubelet vs. Pod SA RBAC:** When a Pod mounts a Secret via `env.valueFrom.secretKeyRef` or `volumes[].secret`, **`kubelet`** fetches that Secret using the node's own credentials—Pod ServiceAccount RBAC (`cybercheck-sa`) **only gates in-container API calls** made directly to `kube-apiserver` (for example, an SDK inside the app calling `GET /api/v1/namespaces/order-system/secrets/cc-api-creds`).

A **`ClusterRole`** has no `namespace` field. Use a `ClusterRole` when:
1. You need access to **cluster-scoped** resources that do not live in any namespace (such as `nodes`, `namespaces`, or `persistentvolumes`).
2. You want to define a **reusable template** once (for example, `read-only-pods`) and bind it inside individual namespaces using a namespaced `RoleBinding`.

### 3. RoleBindings vs. ClusterRoleBindings: Connecting Who to What
A **`RoleBinding`** lives in a specific namespace (`order-system`) and connects `subjects` to one `roleRef`:

- <mark class="attn-highlight">`roleRef` is **immutable** once created!</mark> If you make a typo in `roleRef.name` or `roleRef.kind`, `kubectl apply` will reject your edit. You must delete and recreate the `RoleBinding`.
- A `RoleBinding` can point `roleRef.kind` to either a `Role` (in the same namespace) or a `ClusterRole` (which limits that `ClusterRole`'s permissions strictly to the `RoleBinding`'s namespace!).
- A `ClusterRoleBinding` can **only** point to a `ClusterRole` and grants those permissions across **every namespace** in the cluster.

### 4. Testing Permissions Before Deploying (`kubectl auth can-i`)
Never guess whether your RBAC YAML works. Use `kubectl auth can-i` with `--as` to impersonate a ServiceAccount directly against `kube-apiserver`:

```bash
kubectl auth can-i get secret/cc-api-creds -n order-system \
  --as=system:serviceaccount:order-system:cybercheck-sa
# Expected output: yes

kubectl auth can-i list secrets -n order-system \
  --as=system:serviceaccount:order-system:cybercheck-sa
# Expected output: no
```

Notice the exact username format Kubernetes uses internally for any ServiceAccount:
`system:serviceaccount:<namespace>:<serviceaccount-name>`.

### 5. Managing Kubeconfig Files, Users & Contexts (`kubectl config`)
Every `kubectl` command starts by reading a **kubeconfig** file (by default `~/.kube/config`, or whatever you pass via `--kubeconfig=/path/to/file` or the `KUBECONFIG` environment variable). A kubeconfig file has four top-level blocks:

- **`clusters:`** Server API URLs (`https://10.0.0.10:6443`) and cluster CA certificates.
- **`users:`** Client credentials—typically a TLS client certificate + private key (`client-certificate` / `client-key`) or a bearer token.
- **`contexts:`** Named triplets linking one `cluster`, one `user`, and an optional default `namespace`.
- **`current-context:`** Which context `kubectl` uses right now.

On the CKA exam, you constantly switch clusters and inspect or build contexts using `kubectl config`:

```bash
# View merged kubeconfig (redact secrets by default)
kubectl config view

# List all available contexts (current context is marked with '*')
kubectl config get-contexts

# Print only the active context name
kubectl config current-context

# Register a human user with their signed TLS certificate and private key
kubectl config set-credentials alice \
  --client-certificate=/etc/certs/alice.crt \
  --client-key=/etc/certs/alice.key --embed-certs=true

# Create a context pairing cluster, user, and default namespace
kubectl config set-context alice-order \
  --cluster=kubernetes --user=alice --namespace=order-system

# Switch kubectl to that context
kubectl config use-context alice-order
```

### 6. Human User Certificates via `CertificateSigningRequest` (CSR)
Because Kubernetes has no `kubectl create user` command, human users authenticate with **X.509 client certificates** signed by the cluster's CA. The certificate's Subject Common Name (`CN`) becomes the Kubernetes **Username**, and the Organization (`O`) becomes the user's **Group**.

Here is the exact 5-step CKA workflow to onboard developer `alice` (in group `order-devs`) with read-only access to Pods in `order-system`:

1. **Generate a private key and OpenSSL CSR** (CN = username, O = group):
   ```bash
   openssl genrsa -out alice.key 2048
   openssl req -new -key alice.key -out alice.csr \
     -subj "/CN=alice/O=order-devs"
   ```
2. **Base64-encode the CSR on one single line** and submit a `CertificateSigningRequest` (`certificates.k8s.io/v1`):
   ```bash
   REQ_B64=$(cat alice.csr | base64 | tr -d '\n')
   cat <<EOF | kubectl apply -f -
   apiVersion: certificates.k8s.io/v1
   kind: CertificateSigningRequest
   metadata:
     name: alice-csr
   spec:
     request: ${REQ_B64}
     signerName: kubernetes.io/kube-apiserver-client
     expirationSeconds: 86400
     usages:
       - client auth
   EOF
   ```
   *(Notice the three required fields for a `kubectl` user certificate: `signerName: kubernetes.io/kube-apiserver-client`, `usages: ["client auth"]`, and single-line base64 `request`!)*
3. **Inspect and approve the CSR** as cluster admin:
   ```bash
   kubectl get csr
   kubectl certificate approve alice-csr
   ```
   *(To reject a suspicious request, run `kubectl certificate deny <name>`.)*
4. **Extract the signed certificate** from `.status.certificate`:
   ```bash
   kubectl get csr alice-csr -o jsonpath='{.status.certificate}' \
     | base64 -d > alice.crt
   ```
5. **Bind RBAC permissions to `User: alice` and verify** (a signed cert proves *who* `alice` is, not *what* she can do!):
   ```bash
   kubectl create role order-pod-reader -n order-system \
     --verb=get,list,watch --resource=pods
   kubectl create rolebinding alice-pod-reader -n order-system \
     --role=order-pod-reader --user=alice
   kubectl auth can-i get pods -n order-system --as=alice
   # Expected: yes
   ```

<div class="callout-interview">
<strong>Hire-Ready Interview Signal:</strong> If an interviewer asks <em>"How do you give a Pod access to read one specific Secret without exposing other Secrets in the same namespace?"</em>, answer: Create a dedicated <code>ServiceAccount</code>, create a namespaced <code>Role</code> with <code>apiGroups: [""]</code>, <code>resources: ["secrets"]</code>, <code>verbs: ["get"]</code>, and <code>resourceNames: ["cc-api-creds"]</code> (never <code>list</code>), link them with a <code>RoleBinding</code>, and verify with <code>kubectl auth can-i --as=system:serviceaccount:...</code>.
</div>

---

## Section D: Multi-File Code Walkthrough & Connection Map

In real production repositories, identity, permissions, bindings, and workloads live in separate YAML files. Let us trace all four files in `labs/day-15/working/`.

### File 1: `00-namespace-sas.yaml`
```yaml
apiVersion: v1
kind: Namespace
metadata:
  name: order-system              # [LINK A] Shared namespace for all files
---
apiVersion: v1
kind: ServiceAccount
metadata:
  name: cybercheck-sa             # [LINK B] Identity for credit card service
  namespace: order-system         # [LINK A]
---
apiVersion: v1
kind: ServiceAccount
metadata:
  name: ecommerce-sa              # Separate identity for ecommerce Pods
  namespace: order-system
---
apiVersion: v1
kind: ServiceAccount
metadata:
  name: shipping-sa               # Separate identity for shipping Pods
  namespace: order-system
```

### File 2: `01-cybercheck-role.yaml`
```yaml
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata:
  name: cybercheck-secret-reader  # [LINK C] Referenced by RoleBinding roleRef
  namespace: order-system         # [LINK A] Scoped strictly to order-system
rules:
  - apiGroups: [""]               # "" = Core v1 API group (owns Secrets)
    resources: ["secrets"]        # Must be plural lowercase
    resourceNames:
      - cc-api-creds              # [LINK D] Locks access to ONE Secret only
    verbs: ["get"]                # Never add "list" or "watch" with Secrets!
```

### File 3: `02-cybercheck-binding.yaml`
```yaml
apiVersion: rbac.authorization.k8s.io/v1
kind: RoleBinding
metadata:
  name: cybercheck-secret-binding
  namespace: order-system         # [LINK A] Must match Role & SA namespace
subjects:
  - kind: ServiceAccount          # Who receives the permission
    name: cybercheck-sa           # [LINK B] Matches ServiceAccount name
    namespace: order-system       # [LINK A] Required for ServiceAccount subjects
roleRef:
  apiGroup: rbac.authorization.k8s.io
  kind: Role                      # Can be Role or ClusterRole
  name: cybercheck-secret-reader  # [LINK C] Matches Role metadata.name
```

### File 4: `03-cybercheck-deploy.yaml`
```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: cybercheck
  namespace: order-system         # [LINK A]
spec:
  replicas: 2
  selector:
    matchLabels:
      app: cybercheck
  template:
    metadata:
      labels:
        app: cybercheck
    spec:
      serviceAccountName: cybercheck-sa  # [LINK B] Pod runs as cybercheck-sa
      automountServiceAccountToken: true # Mounts token for K8s API calls
      containers:
        - name: cybercheck-api
          image: nginx:1.27-alpine
          ports:
            - containerPort: 8081
          env:
            - name: CC_API_KEY
              valueFrom:
                secretKeyRef:
                  name: cc-api-creds     # [LINK D] Secret mounted by kubelet;
                  key: API_KEY           # SA Role gates in-container API calls
```

### The 4 File-Connection Chains Map

When auditing multi-file RBAC, trace these four links character-for-character:

```text
[00-namespace-sas.yaml]                        [03-cybercheck-deploy.yaml]
  Namespace: order-system  <==[LINK A]==>        metadata.namespace: order-system
  ServiceAccount: cybercheck-sa <==[LINK B]==>   spec.template.spec.serviceAccountName
        ^                                               |
        | [LINK B]                                      | [LINK D]
        |                                               v
[02-cybercheck-binding.yaml]                   Secret: cc-api-creds
  subjects[0].name: cybercheck-sa                       ^
  subjects[0].namespace: order-system                   | [LINK D]
  roleRef.name: cybercheck-secret-reader                |
        |                                      [01-cybercheck-role.yaml]
        +==========[LINK C]==================>   metadata.name: cybercheck-secret-reader
                                                 rules[0].resourceNames: ["cc-api-creds"]
```

Notice the golden rule of RBAC debugging: if **any one** of `[LINK A]`, `[LINK B]`, `[LINK C]`, or `[LINK D]` has a typo or wrong namespace, Kubernetes applies the YAML without complaining—and your Pod fails at runtime with `403 Forbidden`.

---

## Section E: "Review the AI's Code" Audit Challenge

An AI assistant was asked to generate least-privilege RBAC for `cybercheck` in `labs/day-15/ai-audit-broken/cybercheck-rbac-ai.yaml`. **Before reading the Answer Key below, inspect every line and find 3 security or wiring bugs.**

```yaml
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRole
metadata:
  name: cybercheck-secret-reader
rules:
  - apiGroups: [""]
    resources: ["secrets"]
    verbs: ["get", "list", "watch"]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRoleBinding
metadata:
  name: cybercheck-secret-binding
subjects:
  - kind: ServiceAccount
    name: cybercheck-sa
    namespace: default
roleRef:
  apiGroup: rbac.authorization.k8s.io
  kind: ClusterRole
  name: cybercheck-secret-reader
```

### Audit Answer Key (3 Production Bugs Caught)

1. **Bug 1 — Over-Privileged `ClusterRole` + `ClusterRoleBinding` (Blast Radius Violation):**
   - **Where:** `kind: ClusterRole` and `kind: ClusterRoleBinding`.
   - **Why it breaks production security:** Because a `ClusterRoleBinding` applies across **every namespace in the cluster**, `cybercheck-sa` can now read Secrets in `kube-system`, `production-db`, and every other team's namespace.
   - **How to fix it:** Use a namespaced `Role` and `RoleBinding` inside `order-system`.

2. **Bug 2 — Missing `resourceNames` and Dangerous `list`/`watch` Verbs:**
   - **Where:** `rules[0].verbs: ["get", "list", "watch"]` with no `resourceNames`.
   - **Why it breaks production security:** `list` and `watch` on `secrets` allow the Pod to dump **every Secret** in scope—including `customer-db` and `inventory-db` passwords.
   - **How to fix it:** Set `verbs: ["get"]` and add `resourceNames: ["cc-api-creds"]`.

3. **Bug 3 — Wrong Subject Namespace (`default` instead of `order-system`):**
   - **Where:** `subjects[0].namespace: default`.
   - **Why it breaks production:** Our `cybercheck-sa` ServiceAccount lives in `order-system`, not `default`. Even if the Role were correct, the `cybercheck` Pod in `order-system` would receive **zero** permissions and fail with `403 Forbidden`.
   - **How to catch it fast:** Run `kubectl auth can-i get secret/cc-api-creds -n order-system --as=system:serviceaccount:order-system:cybercheck-sa`. It returns `no` immediately.

---

## Section F: CKA Exam Speed & Inspection Toolkit

RBAC questions are guaranteed on the CKA exam, and imperative commands save several minutes per question.

### Fast RBAC Inspection Commands

| Goal | Command |
|---|---|
| Test if a ServiceAccount can do an action | `kubectl auth can-i get secrets -n order-system --as=system:serviceaccount:order-system:cybercheck-sa` |
| List all permissions a ServiceAccount has | `kubectl auth can-i --list -n order-system --as=system:serviceaccount:order-system:cybercheck-sa` |
| List ServiceAccounts, Roles & RoleBindings | `kubectl get sa,role,rolebinding -n order-system` |
| Inspect exact rules inside a Role | `kubectl describe role cybercheck-secret-reader -n order-system` |
| Inspect subjects & roleRef of a Binding | `kubectl describe rolebinding cybercheck-secret-binding -n order-system` |
| Check which SA a running Pod is using | `kubectl get pod <pod> -n order-system -o jsonpath='{.spec.serviceAccountName}'` |
| List all kubeconfig contexts | `kubectl config get-contexts` |
| Switch active kubeconfig context | `kubectl config use-context <context-name>` |
| List and approve a pending user CSR | `kubectl get csr` and `kubectl certificate approve <csr-name>` |
| Decode a signed CSR certificate | `kubectl get csr <name> -o jsonpath='{.status.certificate}' \| base64 -d > user.crt` |

### Fast Imperative CLI Shortcuts

```bash
alias k=kubectl
export do="--dry-run=client -o yaml"

# 1. Create a ServiceAccount in 1 second
k create sa cybercheck-sa -n order-system

# 2. Generate a Role with exact verb, resource, and resource-name
k create role cybercheck-secret-reader -n order-system \
  --verb=get --resource=secrets --resource-name=cc-api-creds \
  $do > 01-role.yaml

# 3. Generate a RoleBinding linking the ServiceAccount to the Role
k create rolebinding cybercheck-secret-binding -n order-system \
  --role=cybercheck-secret-reader \
  --serviceaccount=order-system:cybercheck-sa $do > 02-binding.yaml

# 4. Generate a ClusterRole and ClusterRoleBinding imperatively
k create clusterrole node-viewer --verb=get,list,watch --resource=nodes
k create clusterrolebinding node-viewer-binding \
  --clusterrole=node-viewer \
  --serviceaccount=order-system:shipping-sa

# 5. Wire a user cert into kubeconfig and switch context
k config set-credentials alice \
  --client-certificate=alice.crt --client-key=alice.key
k config set-context alice-order \
  --cluster=kubernetes --user=alice --namespace=order-system
k config use-context alice-order
```

---

## Section G: End-of-Day CKA Practice Exam Questions (3 Tasks)

Complete all three tasks in a practice cluster before checking the solutions.

### Task 1: Least-Privilege ServiceAccount & Role Chain (Target: 6 Minutes)
- **Namespace:** `order-system` (create if missing).
- **Requirements:**
  1. Create a Secret named `cc-api-creds` in `order-system` with key `API_KEY=test-secret-123`.
  2. Create a ServiceAccount named `cybercheck-sa` in `order-system`.
  3. Create a Role named `cc-reader` in `order-system` that allows **only** `get` on the Secret named `cc-api-creds`.
  4. Create a RoleBinding named `cc-reader-binding` binding `cybercheck-sa` to `cc-reader`.
  5. Verify with `kubectl auth can-i` that `cybercheck-sa` **can** `get secret/cc-api-creds` and **cannot** `list secrets` in `order-system`.

### Task 2: Pod Identity Assignment & ClusterRole Inspection (Target: 7 Minutes)
- **Namespace:** `order-system`.
- **Requirements:**
  1. Create a ServiceAccount named `shipping-sa` in `order-system`.
  2. Create a Pod named `shipping-probe` in `order-system` using image `nginx:1.27-alpine` that runs as `shipping-sa`.
  3. Create a `ClusterRole` named `order-pod-inspector` allowing `get` and `list` on `pods`.
  4. Bind `order-pod-inspector` to `shipping-sa` **only inside `order-system`** (do NOT use a `ClusterRoleBinding`).
  5. Verify `shipping-sa` can `list pods` in `order-system` but **cannot** `list pods` in `default`.

### Task 3: User CSR Approval, RBAC & Kubeconfig Context (Target: 8 Minutes)
- **Namespace:** `order-system`.
- **Requirements:**
  1. Generate a private key `/tmp/alice.key` and CSR `/tmp/alice.csr` with subject `/CN=alice/O=order-devs`.
  2. Create a `CertificateSigningRequest` (`certificates.k8s.io/v1`) named `alice-csr` with `signerName: kubernetes.io/kube-apiserver-client` and `usages: ["client auth"]`, then approve it.
  3. Decode the approved certificate to `/tmp/alice.crt`.
  4. Grant user `alice` `get` and `list` permissions on `pods` in `order-system` via Role `alice-pod-reader` and RoleBinding `alice-pod-reader-binding`.
  5. Add credentials for `alice` and a context named `alice-order` (with namespace `order-system`) to kubeconfig without permanently leaving your admin context, and verify with `kubectl auth can-i get pods -n order-system --as=alice`.

---

### Solution & Verification

<div class="callout-solution">
<strong>Task 1 Solution & Verification:</strong>

```bash
kubectl create ns order-system --dry-run=client -o yaml | kubectl apply -f -
kubectl create secret generic cc-api-creds -n order-system \
  --from-literal=API_KEY=test-secret-123
kubectl create sa cybercheck-sa -n order-system
kubectl create role cc-reader -n order-system \
  --verb=get --resource=secrets --resource-name=cc-api-creds
kubectl create rolebinding cc-reader-binding -n order-system \
  --role=cc-reader --serviceaccount=order-system:cybercheck-sa

# Verification
kubectl auth can-i get secret/cc-api-creds -n order-system \
  --as=system:serviceaccount:order-system:cybercheck-sa
# Expected: yes
kubectl auth can-i list secrets -n order-system \
  --as=system:serviceaccount:order-system:cybercheck-sa
# Expected: no
```
</div>

<div class="callout-solution">
<strong>Task 2 Solution & Verification:</strong>

```bash
kubectl create sa shipping-sa -n order-system
kubectl run shipping-probe -n order-system --image=nginx:1.27-alpine \
  --dry-run=client -o yaml \
  --overrides='{"spec":{"serviceAccountName":"shipping-sa"}}' \
  | kubectl apply -f -

kubectl create clusterrole order-pod-inspector --verb=get,list --resource=pods
# Use RoleBinding (NOT ClusterRoleBinding) to scope a ClusterRole to 1 NS!
kubectl create rolebinding shipping-pod-read -n order-system \
  --clusterrole=order-pod-inspector --serviceaccount=order-system:shipping-sa

# Verification
kubectl get pod shipping-probe -n order-system \
  -o jsonpath='{.spec.serviceAccountName}{"\n"}'
# Expected: shipping-sa
kubectl auth can-i list pods -n order-system \
  --as=system:serviceaccount:order-system:shipping-sa
# Expected: yes
kubectl auth can-i list pods -n default \
  --as=system:serviceaccount:order-system:shipping-sa
# Expected: no
```
</div>

<div class="callout-solution">
<strong>Task 3 Solution & Verification:</strong>

```bash
# 1. Generate key & OpenSSL CSR
openssl genrsa -out /tmp/alice.key 2048
openssl req -new -key /tmp/alice.key -out /tmp/alice.csr \
  -subj "/CN=alice/O=order-devs"

# 2. Submit and approve Kubernetes CSR
REQ_B64=$(base64 < /tmp/alice.csr | tr -d '\n')
cat <<EOF | kubectl apply -f -
apiVersion: certificates.k8s.io/v1
kind: CertificateSigningRequest
metadata:
  name: alice-csr
spec:
  request: ${REQ_B64}
  signerName: kubernetes.io/kube-apiserver-client
  expirationSeconds: 86400
  usages:
    - client auth
EOF
kubectl certificate approve alice-csr

# 3. Extract signed cert
kubectl get csr alice-csr -o jsonpath='{.status.certificate}' \
  | base64 -d > /tmp/alice.crt

# 4. Bind least-privilege Role to user alice
kubectl create role alice-pod-reader -n order-system \
  --verb=get,list --resource=pods
kubectl create rolebinding alice-pod-reader-binding -n order-system \
  --role=alice-pod-reader --user=alice

# 5. Add kubeconfig credentials & context, then verify
CLUSTER=$(kubectl config view -o jsonpath='{.clusters[0].name}')
kubectl config set-credentials alice \
  --client-certificate=/tmp/alice.crt --client-key=/tmp/alice.key
kubectl config set-context alice-order \
  --cluster="${CLUSTER}" --user=alice --namespace=order-system
kubectl config get-contexts
kubectl auth can-i get pods -n order-system --as=alice
# Expected: yes
```
</div>
