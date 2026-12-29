# Day 9: Resource Management — Requests, Limits, QoS, OOMKilled, ResourceQuota, LimitRange & PDB

**CKA Exam Domain:** Workloads & Scheduling (15%) & Troubleshooting (30%)  
**Online Order System Focus:** Sizing `ecommerce`, `cybercheck`, `shipping`, and `customer-db` inside `order-system`, enforcing namespace guardrails with `LimitRange` and `ResourceQuota`, and protecting `customer-db` during node drains with `customer-db-pdb`.

---

## Section A: Before You Read — Plain-English Keywords

Before we size containers or debug a crashing Pod, let us define every resource-management term in plain English.

| Keyword | Plain-English Meaning |
|---|---|
| **Resource Request** | The guaranteed minimum CPU and memory a container asks for. `kube-scheduler` uses **requests** to decide which Worker Node has enough room for the Pod. |
| **Resource Limit** | The hard ceiling on CPU and memory a container is allowed to use. Crossing the CPU limit slows the app down; crossing the memory limit kills the container. |
| **Millicore (`m`)** | One-thousandth of a CPU core (`1000m = 1 vCPU`). `250m` means a container asks for a quarter of one CPU core. |
| **Mebibyte (`Mi`)** | Binary megabyte (`1Mi = 1,048,576 bytes`). Standard unit for Kubernetes memory requests and limits (`128Mi`, `256Mi`, `1Gi`). |
| **CPU Throttling** | When a container hits its CPU limit, the Linux kernel pauses its CPU turns for a few milliseconds. The app slows down, but it does **not** crash. |
| **OOMKilled (Exit 137)** | "Out Of Memory Killed." When a container tries to use more memory than its limit (or the node runs out of RAM), the Linux kernel kills it immediately with exit code `137`. |
| **QoS Class** | "Quality of Service" (`Guaranteed`, `Burstable`, or `BestEffort`). Kubernetes assigns this label automatically to decide which Pods get evicted first under memory pressure. |
| **LimitRange** | A namespace rule that sets default, minimum, and maximum CPU/memory values for **each individual container or Pod** if a developer forgets to specify them. |
| **ResourceQuota** | A namespace rule that caps the **total combined** CPU, memory, and object counts (like Pods or PVCs) that all teams inside one namespace can consume. |
| **PodDisruptionBudget (PDB)** | A safety rule (like `customer-db-pdb`) that tells Kubernetes: *"During voluntary maintenance like `kubectl drain`, never take down too many replicas at once."* |
| **Voluntary Disruption** | Planned maintenance triggered by an admin or autoscaler—such as draining a Worker Node for OS patching or scaling down a cluster. |
| **Involuntary Disruption** | Unplanned failures—such as a physical server crashing, a kernel panic, or a Worker Node losing network connectivity. PDBs cannot stop hardware failures. |
| **PriorityClass** | A cluster-wide object (`scheduling.k8s.io/v1`) that assigns a numeric priority `value` to Pods so critical apps like `customer-db` schedule ahead of batch jobs. |
| **Preemption** | The action `kube-scheduler` takes when a high-priority Pod cannot fit on any node: it evicts lower-priority Pods to free up CPU and memory. |

---

## Section B: The Big Picture & Everyday Analogy

Imagine our **Online Order System** (`ecommerce`, `cybercheck`, `shipping`, `customer-db`, and `inventory-db`) as roommates sharing one **apartment building**:

1. **Requests are your Reserved Fridge Shelf.** Before you move in, the landlord (`kube-scheduler`) checks whether the kitchen has enough shelf space for what you *request*. You are guaranteed that space, even if the fridge gets crowded later.
2. **Limits are the Circuit Breaker on Your Outlet.**
   - **CPU is like water pressure:** If you open the tap past your limit, the valve throttles the flow. Your shower gets slower (CPU throttling), but the pipes do not burst.
   - **Memory is like electrical amperage:** If your space heater pulls more power than the breaker allows, the breaker snaps **off** immediately (`OOMKilled`, exit code `137`).
3. **QoS Classes are the Emergency Eviction Order.** If the building runs low on power, the landlord unplugs tenants in strict order:
   - **`BestEffort`** (no requests or limits set) gets unplugged **first**.
   - **`Burstable`** (requests smaller than limits) gets unplugged **second**.
   - **`Guaranteed`** (requests equal limits for every container) stays plugged in **last**—which is why `customer-db` must always be `Guaranteed`.
4. **`LimitRange` and `ResourceQuota` are Apartment Rules.** `LimitRange` says *"No single roommate may bring a 10-ton industrial freezer"* (per-Pod rules and defaults). `ResourceQuota` says *"The entire apartment `order-system` may not use more than 4 CPUs and 4Gi of RAM total."*
5. **A `PodDisruptionBudget` (`customer-db-pdb`) is the Maintenance Lock.** When a plumber wants to shut off a pipe (`kubectl drain node-2`), `customer-db-pdb` blocks the drain until a healthy replica is running elsewhere.
6. **A `PriorityClass` is the VIP Boarding Pass.** If the building is completely full and a critical tenant (`customer-db`) arrives, the landlord bumps a low-priority temporary guest (**Preemption**) to make room.

---

## Section C: Deep-Dive Textbook Walkthrough

Let us trace how Kubernetes schedules, protects, and troubleshoots resources across `order-system`.

### 1. How `kube-scheduler` Uses Requests (and Ignores Limits)
When you apply `ecommerce`, `kube-scheduler` looks **only** at `spec.containers[*].resources.requests` to pick a Worker Node. Suppose Worker Node 1 has `2000m` CPU total, and existing Pods already request `1800m`. Only `200m` of allocatable CPU remains.

If `ecommerce` requests `250m` CPU, `kube-scheduler` skips Node 1—even if the running Pods on Node 1 are currently idle and using `10m` in real life. If no node has `250m` unreserved CPU, `ecommerce` stays `Pending` with `Insufficient cpu`.

Once placed on a node, a Pod can burst above its `requests` up to its `limits` if the node has spare capacity. However, if all Pods burst at once and the node runs out of memory, `kubelet` starts evicting Pods based on their **QoS Class**.

### 2. The Three QoS Classes (Exact Rules)
Kubernetes computes `status.qosClass` automatically from your `requests` and `limits`:

| QoS Class | Exact Requirement | Order of Eviction | Best Used For |
|---|---|---|---|
| **`Guaranteed`** | <mark class="attn-highlight">Every container sets BOTH CPU and memory limits</mark> and `requests`, and `request == limit` for each. | **Last** (safest) | `customer-db`, `inventory-db`, `etcd` |
| **`Burstable`** | At least one container sets a `request` or `limit`, and it does not meet the strict `Guaranteed` rule. | **Second** | `ecommerce`, `cybercheck`, `shipping` |
| **`BestEffort`** | **No** container in the Pod sets any `requests` or `limits` at all. | **First** (most fragile) | Disposable test Pods only |

Tip: If you set **both** `limits.cpu` and `limits.memory` on every container without setting `requests`, Kubernetes automatically sets `requests = limits` behind the scenes and assigns `Guaranteed`. Setting only `limits.memory` without `limits.cpu` leaves the Pod in `Burstable`.

### 3. Debugging `OOMKilled` (Exit Code 137)
When `shipping` or `ecommerce` crashes with `OOMKilled`, you will see `STATUS: OOMKilled` or `CrashLoopBackOff` in `kubectl get pods -n order-system`.

Run `kubectl describe pod <pod> -n order-system` and check `Last State`:
- `Reason: OOMKilled`
- `Exit Code: 137` (`128 + 9`, meaning Linux sent `SIGKILL` because the container exceeded its `memory` limit, or the node hit a system-wide OOM).

How to fix it safely:
1. Check actual memory usage with `kubectl top pod -n order-system`.
2. Inspect application logs (`kubectl logs <pod> -n order-system --previous`) to confirm whether it is a genuine memory leak or simply an undersized `limits.memory`.
3. Raise `resources.limits.memory` (and adjust `requests.memory` proportionally) in the Deployment manifest.

### 4. `LimitRange` vs. `ResourceQuota` (and How They Work Together)
Platform teams use both objects inside `order-system` to prevent one runaway service from starving the cluster:

- **`ResourceQuota`** caps the **namespace total** (for example, `requests.cpu: "2"`, `limits.memory: "4Gi"`, `pods: "20"`).
  - **Crucial gotcha:** The moment a `ResourceQuota` tracks CPU or memory `requests` and/or `limits` in `order-system`, **every new Pod must specify the matching `requests` and/or `limits`**—otherwise the API Server immediately rejects the Pod with `403 Forbidden: failed quota`.
- **`LimitRange`** solves that gotcha! By defining `default` (limits) and `defaultRequest` (requests) in a `LimitRange` inside `order-system`, any Pod that omits `resources` automatically inherits safe defaults before `ResourceQuota` checks it. `LimitRange` also enforces per-container `min` and `max` bounds.

### 5. Protecting Availability with `PodDisruptionBudget` (`customer-db-pdb`)
Suppose an engineer runs `kubectl drain worker-2 --ignore-daemonsets` to patch the Linux kernel. Without a `PodDisruptionBudget`, `kubelet` evicts `customer-db-0` immediately—even if `customer-db` only has 1 replica or its standby replica is still starting!

A `PodDisruptionBudget` (`policy/v1`) attaches to Pods via `spec.selector.matchLabels` and enforces either:
- **`minAvailable`** (for example, `minAvailable: 1` or `"50%"`): At least this many matching Pods must stay `Ready` during a voluntary eviction.
- **`maxUnavailable`** (for example, `maxUnavailable: 1`): At most this many matching Pods may be down at once.

You may <mark class="attn-highlight">never specify both minAvailable and maxUnavailable</mark> in the same `PDB`. Also note a classic CKA trap: if `customer-db` has `replicas: 1` and `customer-db-pdb` sets `minAvailable: 1`, `kubectl drain` will **block safely** until `customer-db` is scaled or moved—protecting you from accidental downtime.

### 6. `PriorityClass` & Preemption
QoS classes control which running Pods `kubelet` evicts when a node runs out of memory. **`PriorityClass`** (`scheduling.k8s.io/v1`) controls **scheduling order and Preemption** when the cluster has no free capacity for a new Pod.

Every `PriorityClass` is **cluster-scoped** and defines an integer `value` (up to `1,000,000,000` for user workloads; Kubernetes reserves `2,000,000,000+` for built-in classes `system-cluster-critical` and `system-node-critical`):

```yaml
apiVersion: scheduling.k8s.io/v1
kind: PriorityClass
metadata:
  name: order-critical          # Cluster-scoped (no namespace!)
value: 1000000                  # Higher number = higher priority
globalDefault: false            # Only Pods opting in get this priority
preemptionPolicy: PreemptLowerPriority  # Or "Never" to queue without evicting
description: "Reserved for Online Order System databases and payment APIs."
```

To use it, reference `priorityClassName: order-critical` in `Pod.spec`:
- **Scheduling queue:** `kube-scheduler` attempts to place higher-priority `Pending` Pods before lower-priority ones.
- **Preemption (`PreemptLowerPriority`, default):** If `customer-db` (`order-critical`) is `Pending` due to insufficient CPU/RAM, `kube-scheduler` finds a node where evicting lower-priority Pods (such as a `shipping` batch job) frees enough space, evicts them gracefully, and schedules `customer-db`.
- **Non-preempting (`preemptionPolicy: Never`):** The Pod jumps to the front of the waiting queue, but never evicts already-running Pods.
- **PDB interaction:** Preemption makes a best-effort attempt to respect `PodDisruptionBudget`s, though it is not strictly blocked if no other node is viable. Only **one** `PriorityClass` in a cluster may set `globalDefault: true`.

<div class="callout-interview">
<strong>Hire-Ready Interview Signal:</strong> If an interviewer asks <em>"We added a ResourceQuota to our namespace and suddenly CI/CD deployments started failing even though the namespace has plenty of CPU left—why?"</em>, explain that once a <code>ResourceQuota</code> tracks CPU or memory <code>requests</code> and/or <code>limits</code>, the API Server rejects any Pod that omits those fields.

The clean platform fix is pairing the <code>ResourceQuota</code> with a <code>LimitRange</code> that injects <code>default</code> and <code>defaultRequest</code> values automatically.
</div>

---

## Section D: Multi-File Code Walkthrough & Connection Map

Let us inspect the split manifests for `order-system` resource management inside `labs/day-09/working/`. Every line stays within 84 characters.

### File 1: `00-namespace-quota-limitrange.yaml`
```yaml
apiVersion: v1
kind: Namespace
metadata:
  name: order-system          # [LINK A] Scope for Quota, LimitRange & apps
---
apiVersion: v1
kind: LimitRange
metadata:
  name: order-system-defaults
  namespace: order-system     # [LINK A] Injects defaults into order-system
spec:
  limits:
    - type: Container
      default:                # Applied if container omits limits
        cpu: "300m"
        memory: "256Mi"
      defaultRequest:         # Applied if container omits requests
        cpu: "100m"
        memory: "128Mi"
      min:
        cpu: "50m"
        memory: "64Mi"
      max:
        cpu: "1000m"
        memory: "1Gi"
---
apiVersion: v1
kind: ResourceQuota
metadata:
  name: order-system-quota
  namespace: order-system     # [LINK A] Caps total usage in order-system
spec:
  hard:
    requests.cpu: "2"
    requests.memory: "2Gi"
    limits.cpu: "4"
    limits.memory: "4Gi"
    pods: "15"
```

### File 2: `01-ecommerce-burstable-deploy.yaml`
```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: ecommerce
  namespace: order-system     # [LINK A] Checked against Quota & LimitRange
spec:
  replicas: 2
  selector:
    matchLabels:
      app: ecommerce
  template:
    metadata:
      labels:
        app: ecommerce        # [LINK B] Matched by ecommerce-svc selector
    spec:
      containers:
        - name: ecommerce-api
          image: nginx:1.27-alpine
          ports:
            - containerPort: 8080  # [LINK C] Target port inside container
          resources:          # requests < limits => QoS Class: Burstable
            requests:
              cpu: "100m"
              memory: "128Mi"
            limits:
              cpu: "300m"
              memory: "256Mi"
---
apiVersion: v1
kind: Service
metadata:
  name: ecommerce-svc
  namespace: order-system
spec:
  type: ClusterIP
  selector:
    app: ecommerce            # [LINK B] Matches Deployment Pod labels
  ports:
    - port: 80
      targetPort: 8080        # [LINK C] Matches containerPort 8080
```

### File 3: `02-customer-db-guaranteed-pdb.yaml`
```yaml
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: customer-db
  namespace: order-system
spec:
  serviceName: customer-db-headless
  replicas: 2                 # 2 replicas so PDB can keep 1 up on drain
  selector:
    matchLabels:
      app: customer-db
  template:
    metadata:
      labels:
        app: customer-db      # [LINK D] Matched by customer-db-pdb
    spec:
      containers:
        - name: postgres
          image: postgres:16-alpine
          ports:
            - containerPort: 5432
          env:
            - name: POSTGRES_PASSWORD
              value: "demo-pass-only"
          resources:          # requests == limits => QoS Class: Guaranteed
            requests:
              cpu: "250m"
              memory: "256Mi"
            limits:
              cpu: "250m"
              memory: "256Mi"
---
apiVersion: policy/v1
kind: PodDisruptionBudget
metadata:
  name: customer-db-pdb
  namespace: order-system
spec:
  minAvailable: 1             # Blocks voluntary drain if < 1 Pod is Ready
  selector:
    matchLabels:
      app: customer-db        # [LINK D] Must match Pod template labels!
```

### The 4 File-Connection Chains Map

Trace how traffic, config/guardrails, storage, and identity/protection connect across files using our 4 File-Connection Chains:

```text
[1] Traffic (Routing -> Ecommerce):
  [01-ecommerce-burstable-deploy.yaml]
    Service selector: app: ecommerce  ==[LINK B]==> Pod label: app: ecommerce
    Service targetPort: 8080          ==[LINK C]==> containerPort: 8080

[2] Config/Secret (Namespace Guardrails -> Pods & QoS):
  [00-namespace-quota-limitrange.yaml]         [01-ecommerce & 02-customer-db]
    namespace: order-system        <==[LINK A]==  namespace: order-system
    LimitRange (50m..1000m) + Quota (2 CPU)       All Pods must fit within bounds
  ecommerce:   requests (100m/128Mi) < limits (300m/256Mi)  ==> QoS: Burstable
  customer-db: requests (250m/256Mi) = limits (250m/256Mi)  ==> QoS: Guaranteed

[3] Storage (StatefulSet Persistence):
  customer-db mounts pg-data (fast-ssd) on /var/lib/postgresql/data (Day 8)

[4] Identity (Disruption Protection -> Customer DB):
  [02-customer-db-guaranteed-pdb.yaml]
    PDB spec.selector.matchLabels     ==[LINK D]==> StatefulSet Pod labels
      app: customer-db                                app: customer-db
```

---

## Section E: "Review the AI's Code" Audit Challenge

An AI coding assistant generated `labs/day-09/ai-audit-broken/resources-ai-pr.yaml` to enforce quotas on `order-system` and deploy `cybercheck` plus `customer-db-pdb`. **Find 3 subtle production bugs before reading the Answer Key.**

```yaml
apiVersion: v1
kind: ResourceQuota
metadata:
  name: order-system-quota
  namespace: order-system
spec:
  hard:
    requests.cpu: "2"
    requests.memory: "2Gi"
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: cybercheck
  namespace: order-system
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
      containers:
        - name: cybercheck-api
          image: nginx:1.27-alpine
          ports:
            - containerPort: 8081
---
apiVersion: policy/v1
kind: PodDisruptionBudget
metadata:
  name: customer-db-pdb
  namespace: order-system
spec:
  minAvailable: 1
  maxUnavailable: 1
  selector:
    matchLabels:
      app: customer-database
```

### Audit Answer Key (3 Production Bugs Caught)

1. **Bug 1 — `ResourceQuota` Blocks `cybercheck` (No `resources` and No `LimitRange`):**
   - **Where:** `order-system-quota` requires `requests.cpu` and `requests.memory`, while `cybercheck` omits `resources` completely and no `LimitRange` exists in `order-system`.
   - **Why it breaks production:** The `cybercheck` Deployment applies, but its `ReplicaSet` fails to create a single Pod (`0/2` ready). The API Server rejects every Pod with `403 Forbidden: failed quota: order-system-quota: must specify requests.cpu,requests.memory`.
   - **How to catch it fast:** Run `kubectl describe rs -n order-system` or `kubectl get events -n order-system` to see `FailedCreate` quota errors.

2. **Bug 2 — Invalid `PodDisruptionBudget` (`minAvailable` + `maxUnavailable` Together):**
   - **Where:** `customer-db-pdb` sets **both** `minAvailable: 1` and `maxUnavailable: 1`.
   - **Why it breaks production:** Kubernetes rejects the `PDB` manifest on `kubectl apply` because `minAvailable` and `maxUnavailable` are mutually exclusive—you can only set one of them.
   - **How to catch it fast:** Run `kubectl apply --dry-run=server -f resources-ai-pr.yaml` or check the validation error (`spec.maxUnavailable: Forbidden: may not specify both minAvailable and maxUnavailable`).

3. **Bug 3 — `PDB` Selector Typo (`app: customer-database` vs. `app: customer-db`):**
   - **Where:** `customer-db-pdb` uses `matchLabels: app: customer-database`, while `customer-db` Pods carry `app: customer-db`.
   - **Why it breaks production:** Even after removing `maxUnavailable`, the `PDB` matches **zero Pods**. During a node drain, `customer-db` has zero disruption protection and can be evicted without warning.
   - **How to catch it fast:** Run `kubectl get pdb -n order-system` and check `ALLOWED DISRUPTIONS` or `kubectl describe pdb customer-db-pdb -n order-system` (`Total Pods` will show `0`).

---

## Section F: CKA Exam Speed & Inspection Toolkit

Use these fast commands to inspect resource usage, quotas, QoS classes, and PDBs during the exam.

### Fast Resource & Availability Inspection Commands

| Goal | Command |
|---|---|
| Check live CPU and memory usage of Pods | `kubectl top pods -n order-system` |
| Check live CPU and memory usage of Nodes | `kubectl top nodes` |
| Check QoS class of every Pod in `order-system` | `kubectl get pods -n order-system -o custom-columns=NAME:.metadata.name,QOS:.status.qosClass` |
| Check `ResourceQuota` used vs. hard limits | `kubectl describe resourcequota -n order-system` |
| Check `LimitRange` defaults and min/max bounds | `kubectl describe limitrange -n order-system` |
| List all `PDBs` and allowed disruptions | `kubectl get pdb -n order-system` |
| Find `OOMKilled` containers and exit codes | `kubectl describe pod <pod> -n order-system \| grep -E "Reason\|Exit Code"` |
| Create a PDB imperatively in 2 seconds | `kubectl create pdb customer-db-pdb --selector=app=customer-db --min-available=1 -n order-system` |
| Create a ResourceQuota imperatively | `kubectl create quota order-quota --hard=pods=10,requests.cpu=2,requests.memory=2Gi -n order-system` |
| List all PriorityClasses in the cluster | `kubectl get priorityclass` |
| Create a PriorityClass imperatively | `kubectl create priorityclass order-critical --value=1000000 --description="Critical order workloads"` |

---

## Section G: End-of-Day CKA Practice Exam Questions (2 Tasks)

Solve both tasks inside `order-system` on your practice cluster before viewing the solutions.

### Task 1: Namespace Guardrails, QoS Verification & `OOMKilled` Fix (Target: 8 Minutes)
- **Namespace:** `order-system` (create if missing).
- **Requirements:**
  1. Create a `LimitRange` named `order-defaults` in `order-system` for `Container` with `default` (`cpu: 200m`, `memory: 128Mi`) and `defaultRequest` (`cpu: 100m`, `memory: 64Mi`).
  2. Create a `ResourceQuota` named `order-quota` in `order-system` with `hard` limits: `pods: "10"`, `requests.cpu: "2"`, `requests.memory: "2Gi"`.
  3. Deploy a Pod named `shipping-worker` in `order-system` using `nginx:1.27-alpine` **without** specifying `resources` in the Pod YAML. Verify it gets created and check its inherited `resources` and `status.qosClass`.
  4. Create a second Pod named `db-guaranteed` using `busybox:1.36` (`sleep 3600`) that achieves QoS class **`Guaranteed`** with `100m` CPU and `64Mi` memory.

### Task 2: Protect `ecommerce` with a `PodDisruptionBudget` (Target: 6 Minutes)
- **Namespace:** `order-system`.
- **Requirements:**
  1. Create a Deployment named `ecommerce` in `order-system` with `3` replicas, image `nginx:1.27-alpine`, label `app: ecommerce`, and container port `8080`.
  2. Create a `PodDisruptionBudget` named `ecommerce-pdb` in `order-system` that targets `app: ecommerce` and ensures at least `2` Pods remain available during voluntary disruptions.
  3. Verify `kubectl get pdb ecommerce-pdb -n order-system` shows `MIN AVAILABLE: 2` and `ALLOWED DISRUPTIONS: 1`.

---

### Solution & Verification

<div class="callout-solution">
<strong>Task 1 Solution & Verification:</strong>

```bash
kubectl create ns order-system --dry-run=client -o yaml | kubectl apply -f -

# 1. Create LimitRange order-defaults
cat <<'EOF' | kubectl apply -f -
apiVersion: v1
kind: LimitRange
metadata:
  name: order-defaults
  namespace: order-system
spec:
  limits:
    - type: Container
      default:
        cpu: "200m"
        memory: "128Mi"
      defaultRequest:
        cpu: "100m"
        memory: "64Mi"
EOF

# 2. Create ResourceQuota order-quota
kubectl create quota order-quota -n order-system \
  --hard=pods=10,requests.cpu=2,requests.memory=2Gi

# 3. Create shipping-worker without resources and inspect inherited QoS (Burstable)
kubectl run shipping-worker -n order-system --image=nginx:1.27-alpine
kubectl get pod shipping-worker -n order-system -o jsonpath='{.status.qosClass}{"\n"}'
kubectl describe resourcequota order-quota -n order-system

# 4. Create db-guaranteed with requests == limits
cat <<'EOF' | kubectl apply -f -
apiVersion: v1
kind: Pod
metadata:
  name: db-guaranteed
  namespace: order-system
spec:
  containers:
    - name: db
      image: busybox:1.36
      command: ["sh", "-c", "sleep 3600"]
      resources:
        requests:
          cpu: "100m"
          memory: "64Mi"
        limits:
          cpu: "100m"
          memory: "64Mi"
EOF
kubectl get pod db-guaranteed -n order-system -o jsonpath='{.status.qosClass}{"\n"}'
# Expected: Guaranteed
```
</div>

<div class="callout-solution">
<strong>Task 2 Solution & Verification:</strong>

```bash
# 1. Create ecommerce Deployment with 3 replicas
kubectl create deploy ecommerce -n order-system \
  --image=nginx:1.27-alpine --replicas=3 --port=8080

# 2. Create PDB ecommerce-pdb imperatively
kubectl create pdb ecommerce-pdb -n order-system \
  --selector=app=ecommerce --min-available=2

# 3. Wait for Pods and verify PDB status
kubectl rollout status deploy/ecommerce -n order-system
kubectl get pdb ecommerce-pdb -n order-system
# Expected: MIN AVAILABLE = 2, ALLOWED DISRUPTIONS = 1
```
</div>
