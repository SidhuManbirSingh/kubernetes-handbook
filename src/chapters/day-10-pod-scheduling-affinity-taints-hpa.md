# Day 10: Pod Scheduling — nodeSelector, Affinity, Taints, Tolerations, Static Pods & HPA

**CKA Exam Domain:** Workloads & Scheduling (15%)  
**Online Order System Focus:** Placing `customer-db` on dedicated SSD nodes using Taints, Tolerations, and Node Affinity, spreading `ecommerce` across nodes with Pod Anti-Affinity, understanding Static Pods, and autoscaling `ecommerce` with `ecommerce-hpa`.

---

## Section A: Before You Read — Plain-English Keywords

Before we steer Pods onto specific Worker Nodes or autoscale `ecommerce`, let us define every scheduling term in plain English.

| Keyword | Plain-English Meaning |
|---|---|
| **kube-scheduler** | The Control Plane matchmaker that watches for `Pending` Pods and chooses the best Worker Node for each one. |
| **nodeName** | A direct Pod field (`spec.nodeName`) that pins a Pod to a specific node by name, bypassing `kube-scheduler` and ignoring taints completely. |
| **nodeSelector** | The simplest scheduling rule: *"Only place this Pod on a node that has this exact label"* (for example, `disk: ssd`). |
| **nodeAffinity** | An expressive upgrade to `nodeSelector` supporting `In`, `NotIn`, and both **required** (hard) and **preferred** (soft) rules. |
| **podAffinity / podAntiAffinity** | Rules telling the scheduler to **co-locate** (`podAffinity`) or **spread apart** (`podAntiAffinity`) Pods relative to other Pods matching a label. |
| **topologyKey** | The node label that defines "same place" for affinity rules—most commonly `kubernetes.io/hostname` (same node) or `topology.kubernetes.io/zone` (same zone). |
| **Taint** | A "Keep Out" sign placed on a Worker Node (such as `workload=database:NoSchedule`). Pods without a matching badge are blocked. |
| **Toleration** | A "Pass" badge placed on a Pod so it is *allowed* to land on a tainted node. A toleration permits placement; it does not force it. |
| **Taint Effect** | What happens to Pods without a matching toleration: `NoSchedule` (block new), `PreferNoSchedule` (avoid if possible), `NoExecute` (evict existing + block new). |
| **Static Pod** | A Pod managed directly by `kubelet` from a YAML file in `/etc/kubernetes/manifests/`, bypassing `kube-scheduler` completely. |
| **HPA (HorizontalPodAutoscaler)** | A controller (`ecommerce-hpa`) that automatically adds or removes Pod replicas based on CPU, memory, or custom metrics. |
| **VPA (VerticalPodAutoscaler)** | A controller that automatically adjusts a container's CPU and memory `requests` and `limits` up or down instead of changing replica count. |
| **Metrics Server** | A lightweight cluster add-on that collects live CPU and memory usage from every `kubelet` so `kubectl top` and `HPA` can work. |

---

## Section B: The Big Picture & Everyday Analogy

By default, `kube-scheduler` treats all Worker Nodes like identical empty tables. That works for simple stateless tests, but our **Online Order System** has real production needs:

- `customer-db` needs fast local SSD nodes and must not share CPU with noisy `shipping` batch jobs.
- `ecommerce` needs its replicas spread across **different** Worker Nodes so one server reboot never takes down the storefront.
- `ecommerce` also needs to scale from 2 replicas to 6 during a flash sale, then scale back down at midnight.

Think of Kubernetes scheduling like **seating passengers on a flight and managing airport security**:

1. **`nodeSelector` is a Basic Seat Request:** *"Put me in a row labeled `exit-row: true`."* Simple, exact, and rigid.
2. **`nodeAffinity` is a Smart Preference Form:** *"I **require** a seat in Zone A or Zone B (`required`), and I **prefer** an extra-legroom row (`preferred`)."*
3. **`podAntiAffinity` is the "Spread Out the Crew" Rule:** *"Never put two pilots on the same flight."* If one Worker Node goes down, your other `ecommerce` replicas stay online on healthy nodes.
4. **Taints & Tolerations are the VIP Lounge Door:** A Taint is a bouncer at the door saying *"Database VIPs only (`workload=database:NoSchedule`)."* A Toleration is the VIP badge on `customer-db`. Remember: having a VIP badge lets `customer-db` *enter* the VIP lounge, but it does not stop `customer-db` from sitting in general seating unless you also add `nodeAffinity`.
5. **Static Pods are Emergency Exit Lights:** They are wired straight into the building (`kubelet`), so they turn on even if the airport computer (`kube-apiserver`) is offline.
6. **`HPA` (`ecommerce-hpa`) vs. `VPA`:** `HPA` opens extra checkout lanes (more replicas) when the line grows past 70% CPU; `VPA` upgrades an existing cashier to a faster scanner and bigger counter (larger CPU/RAM requests on the same Pod).

---

## Section C: Deep-Dive Textbook Walkthrough

Let us walk through how `kube-scheduler`, Static Pods, and `HPA` work under the hood.

### 1. Inside `kube-scheduler`: Filter, Score, Bind
Every time a Pod appears with `spec.nodeName` empty, `kube-scheduler` runs a two-phase pipeline:
1. **Filtering (Predicates):** Eliminate every node that cannot run the Pod. Reasons a node is filtered out include insufficient unreserved CPU/RAM (`requests`), un-tolerated Taints, failed `nodeSelector` / `required` `nodeAffinity`, or `podAntiAffinity` conflicts. If **zero** nodes pass filtering, the Pod stays **`Pending`**.
2. **Scoring (Priorities):** Rank the surviving nodes from 0 to 100 based on balanced resource usage, `preferred` `nodeAffinity`, and image locality.
3. **Binding:** Write `spec.nodeName: <winner-node>` back to the API Server so that node's `kubelet` starts the container.

### 2. `nodeName`, `nodeSelector`, and `nodeAffinity`
- **`spec.nodeName` (Manual Bypass):** Setting `nodeName: worker-1` in `Pod.spec` hands the Pod straight to `worker-1`'s `kubelet`, completely bypassing `kube-scheduler` (and ignoring taints, selectors, and resource checks). Avoid it in production, but know it for the CKA exam when `kube-scheduler` is down or a question explicitly asks to schedule without the scheduler.
- **`nodeSelector`:** A flat key-value map (`disk: ssd`). It is fast to type on the CKA exam when a single exact label is enough.

When you need `OR` logic, `NotIn`, or soft preferences, use `spec.affinity.nodeAffinity`:
- **`requiredDuringSchedulingIgnoredDuringExecution`:** Hard rule. If no node matches, the Pod stays `Pending`.
- **`preferredDuringSchedulingIgnoredDuringExecution`:** Soft rule with a `weight` (1–100). If no node matches, `kube-scheduler` still schedules the Pod elsewhere rather than leaving it `Pending`.

Notice the suffix `IgnoredDuringExecution`: if someone removes the label from a node *after* the Pod is already running, Kubernetes does **not** evict the running Pod.

### 3. Co-Locating (`podAffinity`) and Spreading (`podAntiAffinity`)
Inter-Pod affinity rules place Pods relative to **other Pods** already running in a topology domain (`kubernetes.io/hostname` for same node, `topology.kubernetes.io/zone` for same zone):
- **`podAffinity` (Pull Together):** Places a Pod in the *same* node or zone as another Pod to reduce network latency—for example, placing `ecommerce` in the same Availability Zone (`topology.kubernetes.io/zone`) as a local Redis session cache.
- **`podAntiAffinity` (Push Apart):** Prevents single points of failure. If `ecommerce` has 3 replicas and all 3 land on `worker-1`, a single node crash causes 100% downtime. Adding `podAntiAffinity` solves this:
  - With **`requiredDuringSchedulingIgnoredDuringExecution`** and `topologyKey: kubernetes.io/hostname`, Kubernetes guarantees no two `ecommerce` Pods share a node. **Warning:** If you only have 3 nodes and scale `ecommerce` to 4 replicas, the 4th Pod will stay `Pending` forever!
  - With **`preferredDuringSchedulingIgnoredDuringExecution`**, Kubernetes spreads replicas across nodes whenever possible, but still allows a 4th replica to schedule if all nodes already have one.

### 4. Taints and Tolerations (and the Exclusive-Node Pattern)
Apply a taint to a node with `kubectl taint`:
```bash
kubectl taint nodes worker-3 workload=database:NoSchedule
```
The three taint effects behave differently:
- **`NoSchedule`:** New Pods without a matching toleration will not be scheduled onto `worker-3`. Existing Pods already on `worker-3` keep running.
- **`PreferNoSchedule`:** Soft version—scheduler tries to avoid `worker-3`, but places Pods there if no other node has room.
- **`NoExecute`:** New Pods without a toleration are blocked **and** existing Pods without a toleration are evicted immediately (unless they set `tolerationSeconds`, which delays eviction for N seconds).

**Critical Rule:** Taints repel *other* Pods from `worker-3`, but <mark class="attn-highlight">a Toleration permits placement; it does not force it</mark>. To dedicate `worker-3` exclusively to `customer-db`, combine:
1. **Taint** on `worker-3`: `workload=database:NoSchedule` (keeps `ecommerce` and `shipping` out).
2. **Label** on `worker-3`: `disk=ssd`.
3. **Toleration + `nodeAffinity`** on `customer-db`: tolerates `workload=database` AND requires `disk=ssd`.

### 5. Static Pods vs. Normal Pods
In `kubeadm` clusters, Control Plane Pods (`kube-apiserver`, `etcd`, `kube-scheduler`, `kube-controller-manager`) run as **Static Pods**.
- `kubelet` watches `/etc/kubernetes/manifests/` (configured via `staticPodPath` in `/var/lib/kubelet/config.yaml`).
- `kubelet` creates a read-only **Mirror Pod** in the API Server so you can see it in `kubectl get pods -n kube-system`.
- If you run `kubectl delete pod <static-pod> -n kube-system`, `kubelet` immediately recreates it because the YAML file is still on disk. To remove a Static Pod, you must delete or move its YAML file out of `/etc/kubernetes/manifests/`.

### 6. Autoscaling with `HPA` (`ecommerce-hpa`)
A `HorizontalPodAutoscaler` (`autoscaling/v2`) checks `Metrics Server` every 15 seconds (default) and adjusts `spec.replicas` on a Deployment or StatefulSet:
```text
Desired Replicas = ceil( Current Replicas × (Current Metric / Target Metric) )
```
For example, if `ecommerce` has 2 replicas averaging `140%` CPU and `ecommerce-hpa` targets `70%`, HPA scales to `ceil(2 × 140 / 70) = 4` replicas (capped by `maxReplicas`).

**Number-one HPA failure:** If `ecommerce` containers do **not** define `resources.requests.cpu`, <mark class="attn-highlight">HPA reports &lt;unknown&gt;/70% and refuses to scale</mark>.

### 7. VerticalPodAutoscaler (VPA) & Trade-Offs vs. HPA
While `HPA` scales **horizontally** (adding or removing replicas), the **VerticalPodAutoscaler (`VPA`, `autoscaling.k8s.io/v1`)** scales **vertically**—automatically right-sizing container CPU and memory `requests` and `limits` based on historical usage.

VPA is an optional Kubernetes autoscaler add-on made of three components:
1. **Recommender:** Monitors historical and live Pod metrics to calculate optimal CPU/memory requests.
2. **Updater:** Evicts Pods whose current requests drift far from the recommendation so a replacement Pod can start with the new size (when `updateMode` is `Recreate` or `Auto`; newer VPA versions also support in-place resize via `InPlaceOrRecreate`).
3. **Admission Controller:** Intercepts new Pod creation requests and injects the recommended `resources` automatically.

```yaml
apiVersion: autoscaling.k8s.io/v1
kind: VerticalPodAutoscaler
metadata:
  name: customer-db-vpa
  namespace: order-system
spec:
  targetRef:
    apiVersion: apps/v1
    kind: StatefulSet
    name: customer-db
  updatePolicy:
    updateMode: "Off"           # "Off" (recommend only), "Initial", "Recreate", "Auto"
  resourcePolicy:
    containerPolicies:
      - containerName: postgres
        minAllowed:
          cpu: "250m"
          memory: "256Mi"
        maxAllowed:
          cpu: "2"
          memory: "4Gi"
```

**HPA vs. VPA Trade-Offs (Critical 2025/2026 CKA Knowledge):**

| Dimension | HPA (`autoscaling/v2`) | VPA (`autoscaling.k8s.io/v1`) |
|---|---|---|
| **How it scales** | Adds/removes Pod replicas (scale out) | Raises/lowers CPU & memory per Pod (scale up) |
| **Best workloads** | Stateless apps (`ecommerce`, `cybercheck`) | Stateful/single-replica apps (`customer-db`) or right-sizing |
| **Disruption** | Zero restarts on existing Pods | `Recreate`/`Auto` evicts & restarts Pods (pair with a PDB!) |
| **Ceiling** | Limited by total cluster nodes | Limited by the largest single Worker Node |

**Golden Rule — Never clash HPA and VPA on the same metric:** Do **not** run both `HPA` (targeting CPU/memory) and `VPA` (`updateMode: Auto/Recreate`) on the same Deployment! If VPA raises `requests.cpu`, the Pod's CPU utilization percentage drops, tricking HPA into scaling down replicas—creating an endless oscillation loop. Safe pairings: run VPA in `updateMode: "Off"` alongside HPA to get sizing recommendations, or drive HPA from a custom metric (like requests per second) while VPA tunes CPU/memory.

<div class="callout-interview">
<strong>Hire-Ready Interview Signal:</strong> If an interviewer asks <em>"How do you dedicate a set of GPU or SSD nodes exclusively to one workload?"</em>, answer: (1) Taint the nodes with <code>NoSchedule</code> so general workloads stay off, (2) Label the nodes (e.g., <code>disk=ssd</code>), and (3) Add both a matching <code>toleration</code> and a required <code>nodeAffinity</code> to the target workload—because a toleration alone permits placement on the tainted node without guaranteeing it.
</div>

---

## Section D: Multi-File Code Walkthrough & Connection Map

Let us inspect the split manifests for Day 10 inside `labs/day-10/working/`. Every line stays within 84 characters.

### File 1: `00-namespace.yaml`
```yaml
apiVersion: v1
kind: Namespace
metadata:
  name: order-system          # Isolates all Online Order System workloads
```

### File 2: `01-ecommerce-antiaffinity-deploy.yaml`
```yaml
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
        app: ecommerce        # [LINK A] Matched by Service & Anti-Affinity
    spec:
      affinity:
        podAntiAffinity:      # Spread ecommerce Pods across Worker Nodes
          preferredDuringSchedulingIgnoredDuringExecution:
            - weight: 100
              podAffinityTerm:
                labelSelector:
                  matchExpressions:
                    - key: app
                      operator: In
                      values: ["ecommerce"]  # [LINK A] Matches own label
                topologyKey: kubernetes.io/hostname
      containers:
        - name: ecommerce-api
          image: nginx:1.27-alpine
          ports:
            - containerPort: 8080  # [LINK B] Matches Service targetPort
          resources:
            requests:
              cpu: "100m"     # [LINK C] Required by HPA to compute % CPU!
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
    app: ecommerce            # [LINK A] Matches Pod template labels
  ports:
    - port: 80
      targetPort: 8080        # [LINK B] Matches containerPort 8080
```

### File 3: `02-ecommerce-hpa.yaml`
```yaml
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: ecommerce-hpa         # Canonical HPA for ecommerce
  namespace: order-system
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: ecommerce           # [LINK C] Must match Deployment metadata.name
  minReplicas: 2
  maxReplicas: 6
  metrics:
    - type: Resource
      resource:
        name: cpu             # Requires requests.cpu on ecommerce Pods
        target:
          type: Utilization
          averageUtilization: 70
```

### File 4: `03-customer-db-dedicated-node.yaml`
```yaml
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: customer-db
  namespace: order-system
spec:
  serviceName: customer-db-headless
  replicas: 1
  selector:
    matchLabels:
      app: customer-db
  template:
    metadata:
      labels:
        app: customer-db
    spec:
      tolerations:            # [LINK D] Lets Pod enter tainted DB nodes
        - key: "workload"
          operator: "Equal"
          value: "database"
          effect: "NoSchedule"
      affinity:
        nodeAffinity:         # [LINK D] Forces Pod onto SSD-labeled nodes
          requiredDuringSchedulingIgnoredDuringExecution:
            nodeSelectorTerms:
              - matchExpressions:
                  - key: disk
                    operator: In
                    values: ["ssd"]
      containers:
        - name: postgres
          image: postgres:16-alpine
          ports:
            - containerPort: 5432
          env:
            - name: POSTGRES_PASSWORD
              value: "demo-pass-only"
          resources:
            requests:
              cpu: "250m"
              memory: "256Mi"
            limits:
              cpu: "250m"
              memory: "256Mi"
```

### The 4 File-Connection Chains Map

Trace how traffic, config/autoscaling, storage, and node placement connect across files using our 4 File-Connection Chains:

```text
[1] Traffic (Service -> Ecommerce Pods & Spread):
  [ecommerce-svc]                     [ecommerce Pods]
    selector: app: ecommerce        ==[A]=> labels: app: ecommerce
    targetPort: 8080                ==[B]=> containerPort: 8080
  [podAntiAffinity.labelSelector]     [Pod template.metadata.labels]
    key: app, values: ["ecommerce"] ==[A]=> app: ecommerce (per hostname)

[2] Config/Secret (HPA -> Deployment -> CPU Request):
  [02-ecommerce-hpa.yaml]             [01-ecommerce-antiaffinity-deploy.yaml]
    scaleTargetRef.name: ecommerce ==[C]==> metadata.name: ecommerce
    metrics: cpu 70%                        containers[0].resources.requests.cpu: 100m

[3] Storage (Dedicated SSD Node Placement -> Worker Node):
  [03-customer-db-dedicated-node.yaml]  [Target Worker Node]
    toleration: workload=database       ==[D]==> Taint: workload=database:NoSchedule
    nodeAffinity: disk In [ssd]         ==[D]==> Label: disk=ssd

[4] Identity (Namespace Isolation):
  [00-namespace.yaml] -> order-system (shared boundary for Deployments, HPA & STS)
```

---

## Section E: "Review the AI's Code" Audit Challenge

An AI coding assistant generated `labs/day-10/ai-audit-broken/scheduling-ai-pr.yaml` to autoscale `ecommerce` and place `customer-db` on a dedicated node tainted `workload=database:NoSchedule` and labeled `disk=ssd`. **Find 3 subtle production bugs before reading the Answer Key.**

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: ecommerce
  namespace: order-system
spec:
  replicas: 4
  selector:
    matchLabels:
      app: ecommerce
  template:
    metadata:
      labels:
        app: ecommerce
    spec:
      affinity:
        podAntiAffinity:
          requiredDuringSchedulingIgnoredDuringExecution:
            - labelSelector:
                matchLabels:
                  app: ecommerce
              topologyKey: kubernetes.io/hostname
      containers:
        - name: ecommerce-api
          image: nginx:1.27-alpine
          ports:
            - containerPort: 8080
---
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: ecommerce-hpa
  namespace: order-system
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: ecommerce-api
  minReplicas: 2
  maxReplicas: 6
  metrics:
    - type: Resource
      resource:
        name: cpu
        target:
          type: Utilization
          averageUtilization: 70
---
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: customer-db
  namespace: order-system
spec:
  serviceName: customer-db-headless
  replicas: 1
  selector:
    matchLabels:
      app: customer-db
  template:
    metadata:
      labels:
        app: customer-db
    spec:
      tolerations:
        - key: "workload"
          operator: "Equal"
          value: "db"
          effect: "NoSchedule"
      containers:
        - name: postgres
          image: postgres:16-alpine
          ports:
            - containerPort: 5432
```

### Audit Answer Key (3 Production Bugs Caught)

1. **Bug 1 — `ecommerce-hpa` Fails to Scale (Target Typo + Missing `requests.cpu`):**
   - **Where:** `ecommerce-hpa` sets `scaleTargetRef.name: ecommerce-api` (the Deployment is named `ecommerce`), **and** the `ecommerce` container omits `resources.requests.cpu`.
   - **Why it breaks production:** `ecommerce-hpa` looks for a Deployment named `ecommerce-api` that does not exist. Even if fixed to `ecommerce`, HPA reports `<unknown>/70%` and never scales because `requests.cpu` is missing.
   - **How to catch it fast:** Run `kubectl describe hpa ecommerce-hpa -n order-system` and check `Reference` and `Conditions` (`FailedGetResourceMetric` or `ScaleTargetNotFound`).

2. **Bug 2 — Hard `podAntiAffinity` Deadlocks on Small Clusters:**
   - **Where:** `ecommerce` uses `requiredDuringSchedulingIgnoredDuringExecution` `podAntiAffinity` with `replicas: 4` on `kubernetes.io/hostname`.
   - **Why it breaks production:** On a 2-node or 3-node cluster (or if `HPA` scales `ecommerce` to 6 replicas), Kubernetes cannot place two `ecommerce` Pods on the same node, so extra replicas stay stuck in `Pending` forever. Use `preferredDuringSchedulingIgnoredDuringExecution` unless you strictly have `nodes >= maxReplicas`.
   - **How to catch it fast:** Run `kubectl describe pod <pending-pod> -n order-system` and check `Events` for `0/3 nodes are available: 3 node(s) didn't match pod anti-affinity rules`.

3. **Bug 3 — `customer-db` Toleration Value Mismatch + Missing `nodeAffinity`:**
   - **Where:** `customer-db` tolerates `value: "db"` instead of `value: "database"`, and omits `nodeAffinity` (`disk=ssd`).
   - **Why it breaks production:** Because `"db" != "database"`, `customer-db` is blocked from the dedicated database node. And without `nodeAffinity`, even a fixed toleration allows `customer-db` to land on regular app nodes instead of the SSD node.
   - **How to catch it fast:** Compare `kubectl describe node <db-node> | grep Taints` against `kubectl get sts customer-db -n order-system -o yaml`.

---

## Section F: CKA Exam Speed & Inspection Toolkit

Memorize these fast scheduling, taint, static Pod, and HPA commands for the CKA exam.

### Fast Scheduling & Autoscaling Commands

| Goal | Command |
|---|---|
| Show all node labels (including zones & hostnames) | `kubectl get nodes --show-labels` |
| Label a node for `nodeSelector` or `nodeAffinity` | `kubectl label node worker-1 disk=ssd` |
| Remove a label from a node | `kubectl label node worker-1 disk-` |
| Add a taint to a node | `kubectl taint node worker-1 workload=database:NoSchedule` |
| Remove a taint from a node (trailing `-`) | `kubectl taint node worker-1 workload=database:NoSchedule-` |
| Inspect taints on all nodes in one line | `kubectl get nodes -o custom-columns=NAME:.metadata.name,TAINTS:.spec.taints` |
| See why a Pod is stuck `Pending` | `kubectl describe pod <pod> -n order-system \| tail -n 15` |
| Create an HPA imperatively in 2 seconds | `kubectl autoscale deploy ecommerce -n order-system --min=2 --max=6 --cpu=70%` |
| Watch HPA scaling and live CPU percentages | `kubectl get hpa -n order-system -w` |
| Inspect VPA recommendations and update mode | `kubectl describe vpa customer-db-vpa -n order-system` |
| Find where Static Pods live on a node (via SSH) | `grep staticPodPath /var/lib/kubelet/config.yaml` |

---

## Section G: End-of-Day CKA Practice Exam Questions (2 Tasks)

Try solving both tasks inside `order-system` on your practice cluster before checking the solutions.

### Task 1: Taint, Label & Dedicated Node Scheduling (Target: 8 Minutes)
- **Namespace:** `order-system` (create if missing).
- **Requirements:**
  1. Pick one Worker Node in your cluster (check `kubectl get nodes`), label it `tier=payment`, and taint it with `dedicated=cybercheck:NoSchedule`. (If using a single-node `minikube` or `kind` cluster, use that node and remove the taint afterward so other labs keep scheduling.)
  2. Deploy a Pod named `cybercheck-pod` in `order-system` using `nginx:1.27-alpine` (`containerPort: 8081`) that **tolerates** `dedicated=cybercheck:NoSchedule` AND uses **`nodeSelector`** `tier: payment` to land specifically on that node.
  3. Verify `cybercheck-pod` is `Running` on the labeled node, then remove the taint from the node when done if on a single-node lab.

### Task 2: Imperative `HPA` & `podAntiAffinity` Spread (Target: 7 Minutes)
- **Namespace:** `order-system`.
- **Requirements:**
  1. Create a Deployment named `ecommerce` in `order-system` with `2` replicas, image `nginx:1.27-alpine`, port `8080`, `requests.cpu=100m`, and `requests.memory=128Mi`.
  2. Create a `HorizontalPodAutoscaler` named `ecommerce-hpa` targeting `Deployment/ecommerce` with `min=2`, `max=5`, and target CPU utilization `70%`.
  3. Verify `kubectl get hpa ecommerce-hpa -n order-system` shows `TARGETS: <val>/70%` (or `<unknown>/70%` only if Metrics Server is not installed in your local cluster) and `MINPODS: 2`, `MAXPODS: 5`.

---

### Solution & Verification

<div class="callout-solution">
<strong>Task 1 Solution & Verification:</strong>

```bash
kubectl create ns order-system --dry-run=client -o yaml | kubectl apply -f -

# 1. Pick a Worker Node (excluding control-plane), label it, and taint it
NODE_NAME=$(kubectl get nodes \
  --selector='!node-role.kubernetes.io/control-plane' \
  --no-headers | awk 'NR==1{print $1}')
kubectl label node "$NODE_NAME" tier=payment --overwrite
kubectl taint node "$NODE_NAME" dedicated=cybercheck:NoSchedule --overwrite

# 2. Deploy cybercheck-pod with Toleration + nodeSelector
cat <<'EOF' | kubectl apply -f -
apiVersion: v1
kind: Pod
metadata:
  name: cybercheck-pod
  namespace: order-system
spec:
  nodeSelector:
    tier: payment
  tolerations:
    - key: "dedicated"
      operator: "Equal"
      value: "cybercheck"
      effect: "NoSchedule"
  containers:
    - name: cybercheck-api
      image: nginx:1.27-alpine
      ports:
        - containerPort: 8081
EOF

# 3. Verify Running & node placement
kubectl wait --for=condition=Ready pod/cybercheck-pod -n order-system --timeout=60s
kubectl get pod cybercheck-pod -n order-system -o wide

# Clean up taint if testing on a single-node cluster:
# kubectl taint node "$NODE_NAME" dedicated=cybercheck:NoSchedule-
```
</div>

<div class="callout-solution">
<strong>Task 2 Solution & Verification:</strong>

```bash
# 1. Create ecommerce Deployment with requests.cpu set (required by HPA!)
kubectl create deploy ecommerce -n order-system \
  --image=nginx:1.27-alpine --replicas=2 --port=8080 \
  --dry-run=client -o yaml | \
  kubectl set resources --local -f - \
    --requests=cpu=100m,memory=128Mi -o yaml | \
  kubectl apply -f -

# 2. Create HPA ecommerce-hpa imperatively
kubectl autoscale deploy ecommerce -n order-system \
  --name=ecommerce-hpa --min=2 --max=5 --cpu=70%

# 3. Verify HPA configuration and target Deployment
kubectl rollout status deploy/ecommerce -n order-system
kubectl get hpa ecommerce-hpa -n order-system
kubectl describe hpa ecommerce-hpa -n order-system
```
</div>
