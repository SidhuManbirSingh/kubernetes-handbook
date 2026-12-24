# Day 19: Cluster Lifecycle with kubeadm — Bootstrapping, Node Upgrades, Cordon & Drain

**CKA Exam Domain:** Cluster Architecture, Installation & Configuration (25%)  
**Online Order System Focus:** Keeping `ecommerce` (`replicas: 3`) and `customer-db` (`customer-db-pdb`, `minAvailable: 1`) online in `order-system` during `kubeadm` node drains and upgrades.

---

## Section A: Before You Read — Plain-English Keywords

Before we upgrade a live cluster or drain a node, let us define every `kubeadm` and cluster lifecycle term in plain English.

| Keyword | Plain-English Meaning |
|---|---|
| **`kubeadm`** | The official Kubernetes command-line tool that bootstraps (builds) a new cluster, joins worker nodes, and upgrades control-plane and worker components safely. |
| **Bootstrapping (`kubeadm init`)** | Setting up the very first control-plane node—generating TLS certificates, starting `etcd` and `kube-apiserver` as static Pods, and printing a `kubeadm join` token. |
| **Joining (`kubeadm join`)** | Connecting a new worker node (or extra control-plane node) to an existing cluster using a short-lived token and CA certificate hash. |
| **Version Skew Policy** | Kubernetes' strict rule on how many minor versions apart components can be. `kube-apiserver` must always be at the **newest** version; `kubelet` can be up to 3 minor versions older, never newer. |
| **`kubeadm upgrade plan`** | A read-only check on the control plane that shows your current version, available target versions, and whether the cluster is healthy enough to upgrade. |
| **`kubeadm upgrade apply`** | The command run **only on the first control-plane node** to upgrade `kube-apiserver`, `kube-controller-manager`, `kube-scheduler`, `etcd`, and CoreDNS. |
| **`kubeadm upgrade node`** | The command run on **worker nodes** (and secondary control-plane nodes) to update local `kubelet` configuration during an upgrade. |
| **`kubectl cordon`** | Marks a node as `SchedulingDisabled` (`Unschedulable`). Existing Pods keep running, but the scheduler will not place any **new** Pods on that node. |
| **`kubectl drain`** | Safely evicts all regular Pods from a node so you can patch the OS or upgrade `kubelet`. It respects `PodDisruptionBudgets` and ignores `DaemonSets` when asked. |
| **`kubectl uncordon`** | Removes the `SchedulingDisabled` mark after maintenance finishes so the node can accept new Pods again. |
| **`PodDisruptionBudget` (`PDB`)** | A safety rule (such as `minAvailable: 1`) that stops `kubectl drain` from evicting too many replicas of an app at the same time. |
| **Static Pod** | A Pod managed directly by `kubelet` from a YAML file in `/etc/kubernetes/manifests/`, not by the API server. Control-plane components run as Static Pods. |

---

## Section B: The Big Picture & Everyday Analogy

Upgrading a Kubernetes cluster is one of the highest-weighted skills on the CKA exam. It is also one of the scariest tasks for junior engineers in production, because a careless reboot can take down the entire **Online Order System**.

To understand how `kubeadm`, `cordon`, `drain`, and `PodDisruptionBudget` work together, picture **renovating lanes on a busy highway bridge without closing traffic**:

1. **Bootstrapping (`kubeadm init` / `kubeadm join`) is building the bridge and opening the tollbooths.** The first control-plane node sets up the command center (`kube-apiserver`, `etcd`, certificates). Worker nodes then drive up with a valid ticket (`kubeadm join --token ...`) and connect to the highway.
2. **Cordon (`kubectl cordon`) is putting up a "Lane Closing Ahead — No New Cars" sign.** Cars already in that lane can keep moving for a moment, but traffic control stops sending new cars into it.
3. **Drain (`kubectl drain`) is gently ushering existing cars into the other open lanes.** Before workers tear up the asphalt (`kubelet` upgrade or Linux kernel patch), every Pod on that node is evicted and rescheduled onto healthy nodes.
4. **A `PodDisruptionBudget` (`customer-db-pdb`) is the bridge safety inspector.** If `customer-db` only has 1 healthy replica running and `minAvailable: 1` is set, the inspector blocks the eviction until a replacement replica is ready on another node.
5. **Upgrading (`kubeadm upgrade` + `apt-get install kubelet`) is repaving the lane in strict order.** You always upgrade the command tower (`kube-apiserver` on control-plane) *before* repaving the individual lanes (`kubelet` on worker nodes).

---

## Section C: Deep-Dive Textbook Walkthrough

Let us walk through the exact sequence of commands used in both real-world production and the CKA exam. Memorizing the **order** of operations prevents 90% of upgrade failures.

### 1. Bootstrapping & Joining Nodes with `kubeadm`
When you build a cluster from scratch using `kubeadm`, every Linux node first needs a container runtime (usually `containerd`) plus three packages: `kubeadm`, `kubelet`, and `kubectl`.

- **Step 1 — Initialize the control plane:** You run `kubeadm init --pod-network-cidr=10.244.0.0/16` (the CIDR must match your CNI plugin, such as Flannel or Calico). This creates `/etc/kubernetes/admin.conf` (your admin `kubeconfig`) and writes Static Pod manifests into `/etc/kubernetes/manifests/`.
- **Step 2 — Install a CNI plugin:** Nodes stay `NotReady` until a CNI network plugin (Calico, Cilium, or Flannel) is applied.
- **Step 3 — Join worker nodes:** `kubeadm init` prints a `kubeadm join` command containing a token (valid for 24 hours) and a `--discovery-token-ca-cert-hash`. If the token expires later, generate a fresh one on the control plane with `kubeadm token create --print-join-command`.

### 2. The Kubernetes Version Skew Policy (Why Order Matters)
You can only upgrade **one minor version at a time** (for example, `1.30.x` -> `1.31.x`, never `1.30` -> `1.32` in one jump). Within a minor upgrade, you must upgrade in this exact order:

1. **First Control-Plane Node** (`kubeadm` -> `kubeadm upgrade apply` -> `drain` -> `kubelet`/`kubectl` -> `uncordon`)
2. **Additional Control-Plane Nodes** (`kubeadm` -> `kubeadm upgrade node` -> `drain` -> `kubelet`/`kubectl` -> `uncordon`)
3. **Worker Nodes, one at a time** (`drain` from control plane -> `kubeadm` -> `kubeadm upgrade node` -> `kubelet`/`kubectl` -> `uncordon` from control plane)

Why control plane first? Because `kube-apiserver` must always be at the highest version in the cluster. If you upgrade a worker's `kubelet` to `1.31` while `kube-apiserver` is still `1.30`, you violate the version skew policy and risk API incompatibilities.

### 3. Step-by-Step: Upgrading the Control-Plane Node
Suppose our cluster is on `1.30.4` and the CKA task asks us to upgrade to `1.31.2` (always check the exact version requested in the exam prompt!).

1. **Upgrade `kubeadm` on the control-plane node:**
   ```bash
   sudo apt-mark unhold kubeadm
   sudo apt-get update && sudo apt-get install -y kubeadm=1.31.2-1.1
   sudo apt-mark hold kubeadm
   ```
   *(Notice `apt-mark unhold` / `hold`—Ubuntu/Debian clusters hold Kubernetes packages so routine `apt upgrade` runs do not accidentally upgrade your cluster!)*

2. **Check the upgrade plan:**
   ```bash
   sudo kubeadm upgrade plan
   ```
   This verifies cluster health and confirms `v1.31.2` is available.

3. **Apply the control-plane upgrade:**
   ```bash
   sudo kubeadm upgrade apply v1.31.2
   ```
   `kubeadm` updates the Static Pod manifests in `/etc/kubernetes/manifests/` (`kube-apiserver`, `kube-controller-manager`, `kube-scheduler`, `etcd`) and waits for them to restart cleanly.

4. **Drain the control-plane node (from an admin shell):**
   ```bash
   kubectl drain controlplane --ignore-daemonsets --delete-emptydir-data
   ```
   Static Pods (`kube-apiserver`, `etcd`) are **not** evicted by `kubectl drain`, so the control plane stays online while regular workloads move elsewhere.

5. **Upgrade `kubelet` and `kubectl`, then restart `kubelet`:**
   ```bash
   sudo apt-mark unhold kubelet kubectl
   sudo apt-get update && sudo apt-get install -y kubelet=1.31.2-1.1 kubectl=1.31.2-1.1
   sudo apt-mark hold kubelet kubectl
   sudo systemctl daemon-reload
   sudo systemctl restart kubelet
   ```

6. **Uncordon the control-plane node:**
   ```bash
   kubectl uncordon controlplane
   ```

### 4. Step-by-Step: Upgrading a Worker Node Safely
Worker nodes host our **Online Order System** (`ecommerce` with 3 replicas, and `customer-db` protected by `customer-db-pdb`). Never SSH into a worker and reboot it blindly!

1. **Drain the worker node from the control plane:**
   ```bash
   kubectl drain worker-1 --ignore-daemonsets --delete-emptydir-data
   ```
   - `--ignore-daemonsets` is almost always required because `DaemonSet` Pods (like `kube-proxy` and your CNI agent) are pinned to every node and cannot be evicted by `drain`.
   - `--delete-emptydir-data` allows `drain` to evict Pods that use temporary `emptyDir` scratch volumes.

2. **SSH into `worker-1` and upgrade `kubeadm`, run `kubeadm upgrade node`, and upgrade `kubelet`/`kubectl`:**
   ```bash
   sudo apt-mark unhold kubeadm kubelet kubectl
   sudo apt-get update && sudo apt-get install -y kubeadm=1.31.2-1.1
   sudo apt-mark hold kubeadm
   sudo kubeadm upgrade node
   sudo apt-get install -y kubelet=1.31.2-1.1 kubectl=1.31.2-1.1
   sudo apt-mark hold kubelet kubectl
   sudo systemctl daemon-reload
   sudo systemctl restart kubelet
   ```

3. **Uncordon `worker-1` from the control plane:**
   ```bash
   kubectl uncordon worker-1
   kubectl get nodes
   ```
   Verify `worker-1` shows `STATUS: Ready` and `VERSION: v1.31.2`.

<div class="callout-interview">
<strong>Hire-Ready Interview Signal:</strong> If an interviewer asks, <em>"What happens when you run kubectl drain on a node hosting a 1-replica StatefulSet protected by a PodDisruptionBudget with minAvailable: 1?"</em> answer clearly: <strong>"kubectl drain uses the Eviction API, not forced Pod deletion. The Eviction API checks the PodDisruptionBudget, sees that evicting the only replica would drop available Pods below 1, and blocks the eviction with HTTP 429 Too Many Requests until the Pod is safely scaled or moved—preventing accidental downtime."</strong>
</div>

---

## Section D: Multi-File Code Walkthrough & Connection Map

In `order-system`, we protect our customer-facing storefront (`ecommerce`) and our database (`customer-db`) during `kubeadm` node drains using two `PodDisruptionBudgets` alongside their workloads.

### File 1: `working/ecommerce-deployment-pdb.yaml`
Notice how `ecommerce` runs `replicas: 3` with `minAvailable: 2` in its PDB, ensuring at least two storefront Pods always serve traffic while a node is drained.

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: ecommerce
  namespace: order-system
spec:
  replicas: 3                          # Spread across nodes for drain resilience
  selector:
    matchLabels:
      app: ecommerce                   # Must match template.metadata.labels
  template:
    metadata:
      labels:
        app: ecommerce
    spec:
      containers:
        - name: web
          image: nginx:1.25-alpine
          ports:
            - containerPort: 80
          readinessProbe:              # Drain waits for new Pods to pass readiness
            httpGet:
              path: /
              port: 80
            initialDelaySeconds: 3
            periodSeconds: 5
---
apiVersion: policy/v1
kind: PodDisruptionBudget
metadata:
  name: ecommerce-pdb
  namespace: order-system
spec:
  minAvailable: 2                      # At least 2 of 3 Pods stay Ready
  selector:
    matchLabels:
      app: ecommerce                   # Targets the ecommerce Deployment Pods
```

### File 2: `working/customer-db-pdb.yaml`
Here is our canonical `customer-db` workload and its `customer-db-pdb` (`minAvailable: 1`) in `order-system`.

```yaml
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: customer-db
  namespace: order-system
spec:
  serviceName: customer-db-svc
  replicas: 2                          # Primary + standby so 1 can be drained
  selector:
    matchLabels:
      app: customer-db
  template:
    metadata:
      labels:
        app: customer-db
    spec:
      containers:
        - name: postgres
          image: postgres:16-alpine
          env:
            - name: POSTGRES_PASSWORD
              value: "demo-pass-change-me"
          ports:
            - containerPort: 5432
---
apiVersion: policy/v1
kind: PodDisruptionBudget
metadata:
  name: customer-db-pdb
  namespace: order-system              # Canonical PDB for customer-db
spec:
  minAvailable: 1                      # Blocks drain if < 1 replica stays up
  selector:
    matchLabels:
      app: customer-db                 # Links PDB to customer-db Pods
```

### Connection Map: Tracing the 4 File-Connection Chains During Node Drain

```
[1. Workload & PDB Chain]
  Deployment (ecommerce, replicas: 3) ──labels: app=ecommerce──> ecommerce-pdb (minAvailable: 2)
  StatefulSet (customer-db, replicas: 2) ─labels: app=customer-db─> customer-db-pdb (minAvailable: 1)

[2. Eviction & Drain Chain]
  kubectl drain worker-1 --ignore-daemonsets --delete-emptydir-data
     ├──> Marks node SchedulingDisabled (cordon)
     ├──> Calls Eviction API for Pods on worker-1
     │      ├──> Checks PDBs in order-system
     │      └──> Evicts only when Ready count stays >= minAvailable
     └──> Skips DaemonSet Pods & Static Pods

[3. kubeadm Upgrade Chain]
  Control Plane: kubeadm upgrade plan -> kubeadm upgrade apply v1.31.2
     └──> Updates /etc/kubernetes/manifests/*.yaml (Static Pods)
  Worker Node:   kubeadm upgrade node -> apt-get install kubelet -> systemctl restart kubelet
     └──> kubectl uncordon worker-1 (Node Ready at v1.31.2)
```

---

## Section E: "Review the AI's Code" Audit Challenge

You asked an AI assistant to generate a `PodDisruptionBudget` and node-maintenance setup for `customer-db` and `ecommerce` in `order-system` before a `kubeadm` upgrade. Review `ai-audit-broken/order-pdb-ai.yaml` carefully—there are **three subtle production bugs**!

```yaml
apiVersion: policy/v1beta1              # BUG 1? Check the API version!
kind: PodDisruptionBudget
metadata:
  name: customer-db-pdb
  namespace: order-system
spec:
  minAvailable: 2                      # BUG 2? Compare with replicas or PDB math!
  maxUnavailable: 1                    # BUG 2! Can both be set?
  selector:
    matchLabels:
      app: customer-database           # BUG 3? Check the actual Pod label!
```

### Audit Answer Key (3 Production Bugs Caught)

1. **Bug 1 — Removed API Version `policy/v1beta1`:**
   - **Where:** `apiVersion: policy/v1beta1`.
   - **Why it breaks production:** `policy/v1beta1` for `PodDisruptionBudget` was permanently removed in Kubernetes 1.25. Applying this file on modern clusters fails immediately with `no matches for kind "PodDisruptionBudget" in version "policy/v1beta1"`.
   - **How to fix it:** Change `apiVersion` to `policy/v1`.

2. **Bug 2 — Setting Both `minAvailable` and `maxUnavailable`:**
   - **Where:** `spec.minAvailable: 2` and `spec.maxUnavailable: 1` together.
   - **Why it breaks production:** Kubernetes rejects any `PodDisruptionBudget` that specifies **both** `minAvailable` and `maxUnavailable` at the same time (`minAvailable` and `maxUnavailable` are mutually exclusive). Furthermore, if `customer-db` only has 2 replicas and you set `minAvailable: 2`, **zero** disruptions are allowed (`ALLOWED DISRUPTIONS: 0`), which permanently freezes `kubectl drain`!
   - **How to fix it:** Remove `maxUnavailable: 1` and set `minAvailable: 1`.

3. **Bug 3 — Mismatched `selector.matchLabels` (`customer-database` vs `customer-db`):**
   - **Where:** `spec.selector.matchLabels.app: customer-database`.
   - **Why it breaks production:** Our `customer-db` Pods carry the label `app: customer-db`. Because `customer-database` matches zero Pods, the PDB protects **nothing**, and `kubectl drain` can evict all database Pods at once!
   - **How to fix it:** Set `app: customer-db`.

---

## Section F: CKA Exam Speed & Inspection Toolkit

Keep these high-speed commands ready during any `kubeadm` upgrade or node maintenance question on the CKA exam.

### Fast Cluster Lifecycle & Drain Commands

| Goal | Command |
|---|---|
| Check node versions, OS, and status | `kubectl get nodes -o wide` |
| Mark a node unschedulable (without evicting) | `kubectl cordon <node>` |
| Safely drain a node for maintenance | `kubectl drain <node> --ignore-daemonsets --delete-emptydir-data` |
| Force drain if a standalone Pod has no controller | `kubectl drain <node> --ignore-daemonsets --delete-emptydir-data --force` |
| Re-enable scheduling on a node | `kubectl uncordon <node>` |
| Check PDB status and allowed disruptions | `kubectl get pdb -n order-system` |
| Generate a fresh `kubeadm join` command | `kubeadm token create --print-join-command` |
| Check `kubeadm` version and upgrade plan | `kubeadm version && sudo kubeadm upgrade plan` |
| Check `kubelet` service status and logs | `sudo systemctl status kubelet && sudo journalctl -u kubelet -n 50` |

### Fast Version-Check Shortcut Before Upgrading

```bash
# 1. Check current node Kubernetes versions
kubectl get nodes

# 2. Check available kubeadm versions in apt (Ubuntu/Debian)
sudo apt-cache madison kubeadm | head -n 5

# 3. Check all Static Pods running on the control plane
ls -la /etc/kubernetes/manifests/
```

---

## Section G: End-of-Day CKA Practice Exam Questions (2 Tasks)

Complete both tasks in your practice cluster before checking the solutions.

### Task 1: Protect `order-system` with PDBs & Safely Drain a Worker Node (Target: 7 Minutes)
- **Context:** You are preparing `worker-1` (or your target node) for a Linux kernel patch.
- **Requirements:**
  1. Ensure namespace `order-system` has `ecommerce` (`replicas: 3`) with `ecommerce-pdb` (`minAvailable: 2`) and `customer-db` (`replicas: 2`) with `customer-db-pdb` (`minAvailable: 1`).
  2. Verify `kubectl get pdb -n order-system` shows `ALLOWED DISRUPTIONS: 1` for both PDBs.
  3. Cordon and drain your target worker node (`--ignore-daemonsets --delete-emptydir-data`), verify the node shows `Ready,SchedulingDisabled`, and then uncordon it.

### Task 2: `kubeadm` Upgrade Readiness & Join Token Generation (Target: 6 Minutes)
- **Context:** You are preparing to add a new worker node and upgrade the control plane.
- **Requirements:**
  1. On a `kubeadm` cluster, check the current `kubeadm` version and run `kubeadm upgrade plan` (or `kubectl version` on single-binary/kind labs) and save the target cluster version to `/tmp/cluster-version.txt`.
  2. Inspect `/etc/kubernetes/manifests/` (on a `kubeadm` node) and record the list of Static Pod manifest filenames into `/tmp/static-manifests.txt`.
  3. Generate a fresh `kubeadm join` command without modifying existing nodes (or inspect `kubeadm token list`).

---

### Solution & Verification

<div class="callout-solution">
<strong>Task 1 Solution & Verification:</strong>

```bash
# 1. Create namespace and apply working manifests
kubectl create ns order-system --dry-run=client -o yaml | kubectl apply -f -
kubectl apply -f labs/day-19/working/

# 2. Wait for Pods and verify PDBs
kubectl rollout status deployment/ecommerce -n order-system
kubectl rollout status statefulset/customer-db -n order-system
kubectl get pdb -n order-system
# Expected: ecommerce-pdb (MIN AVAILABLE 2, ALLOWED DISRUPTIONS 1)
#           customer-db-pdb (MIN AVAILABLE 1, ALLOWED DISRUPTIONS 1)

# 3. Drain a worker node (replace <worker-node> with an actual node name)
kubectl drain <worker-node> --ignore-daemonsets --delete-emptydir-data
kubectl get nodes
# Expected: <worker-node> shows Ready,SchedulingDisabled

# 4. Uncordon after maintenance
kubectl uncordon <worker-node>
kubectl get nodes
# Expected: <worker-node> shows Ready
```
</div>

<div class="callout-solution">
<strong>Task 2 Solution & Verification:</strong>

```bash
# 1. Check version and upgrade plan (on a kubeadm control-plane node)
kubeadm version
sudo kubeadm upgrade plan
kubectl version --short 2>/dev/null || kubectl version -o yaml | grep gitVersion > /tmp/cluster-version.txt
cat /tmp/cluster-version.txt

# 2. List Static Pod manifests on control plane
ls -1 /etc/kubernetes/manifests/ > /tmp/static-manifests.txt
cat /tmp/static-manifests.txt
# Expected: etcd.yaml, kube-apiserver.yaml, kube-controller-manager.yaml, kube-scheduler.yaml

# 3. Generate a fresh join command (valid 24h)
sudo kubeadm token create --print-join-command
```
</div>
