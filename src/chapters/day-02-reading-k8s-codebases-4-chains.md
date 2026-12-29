# Day 2: Reading K8s Codebases & Tracing the 4 File Connection Chains

**CKA Exam Domain:** Workloads & Scheduling / Troubleshooting (Cross-Cutting Core Skill)  
**Online Order System Focus:** Tracing how `ecommerce` ("Process Order") connects across split YAML files inside `order-system`.

---

## Section A: Before You Read — Plain-English Keywords

Before we open a multi-file Kubernetes repository, let us define every key term in plain English.

| Keyword | Plain-English Meaning |
|---|---|
| **Multi-File Manifest** | Splitting a Kubernetes application into several small `.yaml` files (one for Namespace, one for ConfigMap, one for Deployment, one for Service) instead of one giant file. |
| **Namespace** | A virtual folder inside a Kubernetes cluster that groups related resources together and keeps their names separate from other teams. |
| **Label** | A simple `key: value` sticker (like `app: ecommerce`) attached to a Kubernetes object so other objects can find and group it. |
| **Selector** | A filter rule (like `matchLabels: {app: ecommerce}`) that tells a Service or Deployment which labeled Pods it owns or sends traffic to. |
| **ServiceAccount (SA)** | A non-human identity card assigned to a Pod so the app inside it can prove who it is to the Kubernetes API or cloud IAM. |
| **ConfigMap** | A Kubernetes object that holds non-sensitive configuration settings (like `DB_HOST` or `LOG_LEVEL`) separately from your container image. |
| **Secret** | A Kubernetes object meant for sensitive values (like database passwords or credit card API keys) so they are not hardcoded in YAML or images. |
| **EndpointSlice** | An automatically updated list of live Pod IP addresses and ports that match a Service's selector. |
| **StorageClass** | A cluster-level profile (like `fast-ssd`) that tells Kubernetes what type of disk to create when a database asks for storage. |
| **PersistentVolumeClaim (PVC)** | A storage ticket that a StatefulSet or Pod uses to request a real, persistent disk that survives container restarts. |
| **Dangling Reference** | A silent bug where File A points to a name, label, or key in File B that does not exist or is spelled slightly differently. |
| **Dry Run** | Running `kubectl apply --dry-run=client` or `--dry-run=server` to check YAML syntax and API rules without actually changing the cluster. |

---

## Section B: The Big Picture & Everyday Analogy

When you look at a real production Kubernetes repository—or the output of an AI coding assistant—you rarely see a single YAML file. Instead, you see a folder full of files named `00-namespace.yaml`, `01-sa.yaml`, `02-config.yaml`, `03-deploy.yaml`, and `04-svc.yaml`.

New engineers often read these files from top to bottom like a Python script and feel completely lost. That happens because **YAML files are not executed in order; they are wired together by invisible strings**.

Picture **assembling a flat-pack office desk and plugging in the computer**:

1. **[1] The Traffic Chain** is like the office phone directory (`Service`). The directory says "Dial extension 80 to reach Process Order (`app: ecommerce`) on desk jack `8080`." If the sticker on the desk says `app: ecommerce-web` or the phone is plugged into jack `80`, callers hear dead air.
2. **[2] The Config & Secret Chain** is like the wall outlet and instruction binder (`ConfigMap` and `Secret`). The computer expects a binder labeled `ecommerce-config` with a page called `DB_HOST`. If the binder is named `ecom-config`, the computer boots without knowing where its database lives.
3. **[3] The Storage Chain** is like the locked filing cabinet (`StorageClass` and `PVC`). A database asks for a `fast-ssd` cabinet named `pg-data`. If the cabinet type does not exist, the database waits forever in `Pending`.
4. **[4] The Identity & Ownership Chain** is like matching the employee badge (`ServiceAccount`) and department sticker (`Labels`) to the right desk. If the badge says `ecommerce-sa` on the desk order, HR must have actually printed `ecommerce-sa`.

<mark class="attn-highlight">Kubernetes rarely rejects a broken link between two files when you run `kubectl apply`.</mark> Both files look valid on their own, so the cluster accepts them silently—and your app fails at runtime. Learning to trace these **4 File Connection Chains** turns chaotic YAML folders into a clear blueprint.

---

## Section C: Deep-Dive Textbook Walkthrough

Let us walk through each of the **4 File Connection Chains** in detail and see exactly which YAML fields form each link. Every time you read a Kubernetes codebase or review AI-generated manifests, scan these four chains in order.

### Chain 1: The Traffic Chain
The Traffic Chain is the number-one source of silent outages in Kubernetes. It connects four separate fields across two files:

1. **Namespace match:** `Service.metadata.namespace` must equal `Deployment.metadata.namespace`. A Service in `default` can never select Pods in `order-system`.
2. **Label selector match:** `Service.spec.selector` (for example, `app: ecommerce`) must match `Pod.metadata.labels` (`app: ecommerce` and `tier: frontend`). Notice that the Service only checks the labels you list in `selector`; extra labels on the Pod like `tier: frontend` are allowed.
3. **Port translation:** `Service.spec.ports[0].port` (`80`) is the front-door port that callers use (`http://ecommerce-svc:80`). `targetPort` (`8080`) is the back-door port inside the container, which must match `containerPort: 8080` and the port your app actually listens on.
4. **EndpointSlice creation:** When Namespace + Selector + TargetPort align, the EndpointSlice controller automatically writes the live Pod IPs (`10.244.x.y:8080`) into an `EndpointSlice` object.

### Chain 2: The Config & Secret Chain
Applications in `order-system` never bake database hostnames or passwords into container images. Instead, Pods pull them at startup from `ConfigMaps` and `Secrets`:

- **Bulk injection (`envFrom`):** `configMapRef.name: ecommerce-config` loads every key-value pair (`DB_HOST`, `LOG_LEVEL`) as environment variables inside the container.
- **Single-key injection (`valueFrom`):** `secretKeyRef` picks one specific key (`API_KEY` from `cc-api-creds`) and maps it to an environment variable.
- **Volume mount (`volumes` -> `volumeMounts`):** Mounts a ConfigMap or Secret as files in a folder (for example, `/etc/config`). Note that the `volumes[].name` in the Pod spec must match `volumeMounts[].name` in the container spec.

If a referenced `ConfigMap` or `Secret` is missing (or a key is misspelled), the Pod fails to start with **`CreateContainerConfigError`**.

### Chain 3: The Storage & Persistence Chain
Stateless services like `ecommerce` can lose their local disk when a Pod restarts, because customer data lives in `customer-db`. Stateful databases, however, need permanent disks:

1. A `StorageClass` (such as `fast-ssd`) defines the CSI driver and disk speed.
2. A `PersistentVolumeClaim` (or `volumeClaimTemplates` inside a `StatefulSet`) requests size (e.g., `10Gi`) and references `storageClassName: fast-ssd`.
3. The Pod's `volumeMounts[].name` matches `volumeClaimTemplates[].metadata.name` (like `pg-data` for `customer-db`).

### Chain 4: The Identity & Ownership Chain
Every workload in `order-system` needs two kinds of identity: **who owns the Pods** and **who the Pods are allowed to act as**.

- **Deployment -> Pod Ownership:** A Deployment uses `spec.selector.matchLabels` to find the Pods it manages. Those labels **must** be a subset of `spec.template.metadata.labels`. If they do not match, `kube-apiserver` rejects the Deployment immediately.
- **Pod -> ServiceAccount:** Inside `spec.template.spec`, the field `serviceAccountName: ecommerce-sa` links the Pod to a `ServiceAccount` object in the **same namespace**. <mark class="attn-highlight">If `ecommerce-sa` does not exist yet, the ReplicaSet stays stuck at `0` Pods</mark> because the API Server's `ServiceAccount` admission controller rejects Pod creation.

<div class="callout-interview">
<strong>Hire-Ready Interview Signal:</strong> If an interviewer shows you a multi-file repo where Pods are running but traffic returns 503, say: <em>"I trace the 4 File Connection Chains in order—starting with the Traffic Chain by running <code>kubectl get endpointslices -n order-system</code>. If the EndpointSlice is empty, I compare <code>Service.spec.selector</code> against <code>Pod.metadata.labels</code> and verify <code>targetPort</code> matches <code>containerPort</code>."</em>
</div>

---

## Section D: Multi-File Code Walkthrough & Connection Map

Let us inspect all five working YAML files for `ecommerce` ("Process Order") in `labs/day-02/working/`. Notice how every file stays small, focused, and easy to audit.

### File 1: `00-namespace.yaml`
```yaml
apiVersion: v1
kind: Namespace
metadata:
  name: order-system          # [CHAIN 1-4] Shared boundary for all files
  labels:
    project: online-orders
```

### File 2: `01-ecommerce-sa.yaml`
```yaml
apiVersion: v1
kind: ServiceAccount
metadata:
  name: ecommerce-sa          # [CHAIN 4] Linked by Deployment serviceAccountName
  namespace: order-system
  labels:
    app: ecommerce
    tier: frontend
```

### File 3: `02-ecommerce-config.yaml`
```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: ecommerce-config      # [CHAIN 2] Linked by Deployment envFrom
  namespace: order-system
  labels:
    app: ecommerce
    tier: frontend
data:
  DB_HOST: customer-db-headless  # Headless DNS name of Customer DB (Day 5)
  LOG_LEVEL: info                # Standard runtime log verbosity
```

### File 4: `03-ecommerce-deploy.yaml`
```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: ecommerce
  namespace: order-system
  labels:
    app: ecommerce
    tier: frontend
spec:
  replicas: 2
  selector:
    matchLabels:
      app: ecommerce          # [CHAIN 4] Must match template.metadata.labels
  template:
    metadata:
      labels:
        app: ecommerce        # [CHAIN 1 & 4] Matched by Service & Deployment
        tier: frontend
    spec:
      serviceAccountName: ecommerce-sa  # [CHAIN 4] Matches 01-ecommerce-sa.yaml
      containers:
        - name: ecommerce-api
          image: python:3.12-slim
          command: ["python3", "-m", "http.server", "8080"]
          ports:
            - name: http
              containerPort: 8080       # [CHAIN 1] Matches Service targetPort
          envFrom:
            - configMapRef:
                name: ecommerce-config  # [CHAIN 2] Matches 02-ecommerce-config
          resources:
            requests:
              cpu: "100m"
              memory: "128Mi"
            limits:
              cpu: "250m"
              memory: "256Mi"
```

### File 5: `04-ecommerce-svc.yaml`
```yaml
apiVersion: v1
kind: Service
metadata:
  name: ecommerce-svc
  namespace: order-system
  labels:
    app: ecommerce
    tier: frontend
spec:
  type: ClusterIP
  selector:
    app: ecommerce            # [CHAIN 1] Must match Pod template labels
  ports:
    - name: http
      port: 80                # Front-door port for callers in order-system
      targetPort: 8080        # [CHAIN 1] Must match containerPort: 8080
```

### The 4 File-Connection Chains Map

Trace how every link connects across the files above (plus Chain 4 previewed for Day 5):

```text
CHAIN 1 (Traffic)
  04-ecommerce-svc.yaml:
    metadata.namespace: order-system  ==  03-ecommerce-deploy.yaml
    spec.selector: app: ecommerce     --> template.metadata.labels: app: ecommerce
    spec.ports[0].targetPort: 8080    --> containers[0].ports[0].containerPort: 8080
                                            |
                                            v
                                     [EndpointSlice: 10.244.x.y:8080]

CHAIN 2 (Config & Secret)
  02-ecommerce-config.yaml: metadata.name (ecommerce-config)
    data: DB_HOST=customer-db-headless, LOG_LEVEL=info
       ^
       | envFrom[0].configMapRef.name: ecommerce-config
  03-ecommerce-deploy.yaml: containers[0] receives DB_HOST & LOG_LEVEL

CHAIN 3 (Storage - used by customer-db / inventory-db on Day 5)
  StorageClass (fast-ssd) <-- PVC / volumeClaimTemplates (pg-data)
       ^
       | volumeMounts[].name: pg-data
  StatefulSet Pod (customer-db-0)

CHAIN 4 (Identity & Ownership)
  01-ecommerce-sa.yaml: metadata.name (ecommerce-sa)
       ^
       | serviceAccountName: ecommerce-sa
  03-ecommerce-deploy.yaml: spec.selector.matchLabels (app: ecommerce)
       +--> template.metadata.labels (app: ecommerce, tier: frontend)
```

---

## Section E: "Review the AI's Code" Audit Challenge

An AI assistant generated `labs/day-02/ai-audit-broken/order-service-ai-pr.yaml` to wire up `ecommerce` in `order-system`. **Inspect every connection chain and find 3 subtle production bugs before reading the Answer Key.**

```yaml
apiVersion: v1
kind: ServiceAccount
metadata:
  name: ecommerce-sa
  namespace: order-system
---
apiVersion: v1
kind: ConfigMap
metadata:
  name: ecommerce-config
  namespace: order-system
data:
  DB_HOST: customer-db-headless
  LOG_LEVEL: info
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: ecommerce
  namespace: order-system
spec:
  replicas: 2
  selector:
    matchLabels:
      app: ecommerce
  template:
    metadata:
      labels:
        app: ecommerce
        tier: frontend
    spec:
      serviceAccountName: ecommerce-service-account
      containers:
        - name: ecommerce-api
          image: python:3.12-slim
          command: ["python3", "-m", "http.server", "8080"]
          ports:
            - containerPort: 8080
          envFrom:
            - configMapRef:
                name: ecommerce-cfg
---
apiVersion: v1
kind: Service
metadata:
  name: ecommerce-svc
  namespace: order-system
spec:
  type: ClusterIP
  selector:
    app: ecommerce
  ports:
    - port: 80
      targetPort: 80
```

### Audit Answer Key (3 Production Bugs Caught)

1. **Bug 1 — Chain 4 Broken (`serviceAccountName` mismatch):**
   - **Where:** `Deployment.spec.template.spec.serviceAccountName` says `ecommerce-service-account`, while the `ServiceAccount` created in the same file is named `ecommerce-sa`.
   - **Why it breaks production:** The ReplicaSet controller tries to create Pods with a non-existent ServiceAccount, so `kubectl get deploy` shows `0/2` ready and Pods never even appear!
   - **How to catch it fast:** Run `kubectl describe rs -n order-system` and check `Events` for `pods "..." is forbidden: error looking up service account order-system/ecommerce-service-account: serviceaccount "ecommerce-service-account" not found`.

2. **Bug 2 — Chain 2 Broken (`configMapRef.name` typo):**
   - **Where:** `Deployment.spec.template.spec.containers[0].envFrom[0].configMapRef.name` says `ecommerce-cfg`, but the `ConfigMap` is named `ecommerce-config`.
   - **Why it breaks production:** Even after fixing the ServiceAccount, every Pod gets stuck in **`CreateContainerConfigError`** because `kubelet` cannot find `ecommerce-cfg`.
   - **How to catch it fast:** Run `kubectl get pods -n order-system` to see `CreateContainerConfigError`, then `kubectl describe pod <pod> -n order-system` to see the missing ConfigMap name.

3. **Bug 3 — Chain 1 Broken (`targetPort` vs `containerPort` mismatch):**
   - **Where:** The container listens on `8080` (`http.server 8080` and `containerPort: 8080`), but `Service.spec.ports[0].targetPort` is set to `80`.
   - **Why it breaks production:** The `EndpointSlice` populates with Pod IPs on port `80`, so traffic arrives at the Pod on port `80` where nothing is listening, causing `Connection refused`.
   - **How to catch it fast:** Run `kubectl get endpointslices -n order-system`—it will show `PORTS: 80` instead of `8080`.

---

## Section F: CKA Exam Speed & Inspection Toolkit

Use these commands to trace all 4 File Connection Chains in seconds during debugging or on the CKA exam.

| Chain | Fast Inspection Command |
|---|---|
| **Chain 1 (Endpoints)** | `kubectl get endpointslices -n order-system -l kubernetes.io/service-name=ecommerce-svc` |
| **Chain 1 (Port Check)** | `kubectl describe svc ecommerce-svc -n order-system` |
| **Chain 2 (ConfigMap)** | `kubectl get cm ecommerce-config -n order-system -o yaml` |
| **Chain 2 (Pod Env)** | `kubectl exec -n order-system deploy/ecommerce -- env \| grep -E 'DB_HOST\|LOG_LEVEL'` |
| **Chain 3 (Storage)** | `kubectl get pvc,pv,sc -n order-system` |
| **Chain 4 (SA & Labels)** | `kubectl get deploy ecommerce -n order-system -o jsonpath='{.spec.template.spec.serviceAccountName}'` |
| **Chain 4 (RS Events)** | `kubectl describe rs -n order-system -l app=ecommerce` |
| **All-in-One Check** | `kubectl get sa,cm,deploy,rs,po,svc,endpointslices -n order-system` |

---

## Section G: End-of-Day CKA Practice Exam Questions (2 Tasks)

Complete both tasks in `order-system` before checking the solutions.

### Task 1: Trace and Fix a Broken Multi-File Deployment (Target: 7 Minutes)
- **Context:** Apply `labs/day-02/ai-audit-broken/order-service-ai-pr.yaml` into a fresh `order-system` namespace (ensure `order-system` exists first).
- **Requirements:**
  1. Do not delete and recreate from `working/`. Instead, diagnose each failure live using `kubectl describe` and `kubectl get`.
  2. Fix the broken `ServiceAccount` reference, the broken `ConfigMap` reference, and the broken `Service` `targetPort` so that `ecommerce` reaches `2/2` Ready and `ecommerce-svc` routes port `80` to `8080`.
  3. Verify from inside a temporary Pod or `kubectl exec` that `DB_HOST` equals `customer-db-headless`.

### Task 2: Imperative ConfigMap & Label Audit (Target: 5 Minutes)
- **Namespace:** `order-system`.
- **Requirements:**
  1. Create a `ServiceAccount` named `shipping-sa` and a `ConfigMap` named `shipping-config` with key `CARRIER_MODE=express` using imperative `kubectl` commands.
  2. Save the list of all Pod names in `order-system` that carry label `tier=frontend` to `/tmp/frontend-pods.txt` (one name per line, no headers).

---

### Solution & Verification

<div class="callout-solution">
<strong>Task 1 Solution & Verification:</strong>

```bash
# 1. Create namespace and apply the broken manifest
kubectl create ns order-system --dry-run=client -o yaml | kubectl apply -f -
kubectl apply -f labs/day-02/ai-audit-broken/order-service-ai-pr.yaml

# 2. Diagnose ReplicaSet event (missing ServiceAccount)
kubectl describe rs -n order-system
# Fix Deployment serviceAccountName -> ecommerce-sa
kubectl patch deploy ecommerce -n order-system --type='json' \
  -p='[{"op":"replace","path":"/spec/template/spec/serviceAccountName",
        "value":"ecommerce-sa"}]'

# 3. Diagnose Pod CreateContainerConfigError (missing ConfigMap ecommerce-cfg)
kubectl get pods -n order-system
kubectl patch deploy ecommerce -n order-system --type='json' \
  -p='[{"op":"replace",
        "path":"/spec/template/spec/containers/0/envFrom/0/configMapRef/name",
        "value":"ecommerce-config"}]'

# 4. Fix Service targetPort 80 -> 8080
kubectl patch svc ecommerce-svc -n order-system --type='json' \
  -p='[{"op":"replace","path":"/spec/ports/0/targetPort","value":8080}]'

# 5. Verify 2/2 Ready, EndpointSlice port 8080, and env var DB_HOST
kubectl rollout status deploy/ecommerce -n order-system
kubectl get endpointslices -n order-system -l kubernetes.io/service-name=ecommerce-svc
kubectl exec -n order-system deploy/ecommerce -- env | grep DB_HOST
```
</div>

<div class="callout-solution">
<strong>Task 2 Solution & Verification:</strong>

```bash
# 1. Create shipping-sa and shipping-config imperatively
kubectl create sa shipping-sa -n order-system
kubectl create configmap shipping-config -n order-system \
  --from-literal=CARRIER_MODE=express

# 2. Save tier=frontend Pod names without headers
kubectl get pods -n order-system -l tier=frontend --no-headers \
  -o custom-columns=NAME:.metadata.name > /tmp/frontend-pods.txt
cat /tmp/frontend-pods.txt
```
</div>
