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
| **Stacked vs. External `etcd`** | The two High Availability (HA) control-plane layouts: **Stacked** runs `etcd` on the same servers as `kube-apiserver`; **External** runs `etcd` on its own dedicated servers. |
| **Control-Plane Endpoint (`:6443`)** | A stable load balancer DNS name or virtual IP (`--control-plane-endpoint`) placed in front of all HA control-plane nodes so `kubelet` and `kubectl` never depend on one server. |
| **Raft Quorum (`2n+1`)** | The odd-number majority rule (`3` nodes survive `1` loss; `5` nodes survive `2` losses) required for an HA `etcd` cluster to keep accepting writes. |
| **`kubeadm certs`** | Built-in `kubeadm` subcommands (`check-expiration` and `renew all`) used to inspect and renew cluster TLS certificates stored under `/etc/kubernetes/pki/`. |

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

### 1. Bootstrapping a Cluster From Scratch with `kubeadm`
When you build a Kubernetes cluster from bare Linux servers using `kubeadm`, every node (control plane and workers) must complete four OS prerequisites before running `kubeadm init` or `kubeadm join`:

1. **Disable swap** (`kubelet` expects swap off by default):
   ```bash
   sudo swapoff -a
   sudo sed -i '/ swap / s/^/#/' /etc/fstab
   ```
2. **Load kernel modules and enable IPv4 forwarding** so Pod networking and `iptables` work:
   ```bash
   cat <<'EOF' | sudo tee /etc/modules-load.d/k8s.conf
   overlay
   br_netfilter
   EOF
   sudo modprobe overlay
   sudo modprobe br_netfilter

   cat <<'EOF' | sudo tee /etc/sysctl.d/k8s.conf
   net.bridge.bridge-nf-call-iptables  = 1
   net.bridge.bridge-nf-call-ip6tables = 1
   net.ipv4.ip_forward                 = 1
   EOF
   sudo sysctl --system
   ```
3. **Configure `containerd` to use the `systemd` cgroup driver** (`SystemdCgroup = true` is mandatory so `containerd` and `kubelet` agree on resource cgroups):
   ```bash
   sudo mkdir -p /etc/containerd
   containerd config default | sudo tee /etc/containerd/config.toml >/dev/null
   sudo sed -i 's/SystemdCgroup = false/SystemdCgroup = true/' \
     /etc/containerd/config.toml
   sudo systemctl restart containerd && sudo systemctl enable containerd
   ```
4. **Install `kubeadm`, `kubelet`, and `kubectl`**, then initialize the first control plane, copy `admin.conf`, install a CNI plugin, and join worker nodes:
   ```bash
   # On the first control-plane node:
   sudo kubeadm init --pod-network-cidr=10.244.0.0/16

   # Configure kubectl for your shell:
   mkdir -p $HOME/.kube
   sudo cp -i /etc/kubernetes/admin.conf $HOME/.kube/config
   sudo chown $(id -u):$(id -g) $HOME/.kube/config

   # Install a CNI plugin (e.g., Flannel or Calico) so Nodes become Ready:
   FLANNEL_URL="https://github.com/flannel-io/flannel/releases/latest"
   kubectl apply -f "${FLANNEL_URL}/download/kube-flannel.yml"

   # Generate a fresh join command anytime (tokens expire after 24h):
   sudo kubeadm token create --print-join-command
   # Run the printed `sudo kubeadm join <ip>:6443 --token ...`
   # `--discovery-token-ca-cert-hash ...` command on each worker node!
   ```

### 2. High Availability (HA) Control Plane Architecture
A single control-plane node is a single point of failure: if that VM crashes, you cannot schedule new Pods or run `kubectl`. Production clusters run a **High Availability (HA) control plane** with two architectural choices:

- **Stacked `etcd` topology (most common):** Each control-plane node runs `kube-apiserver`, `kube-controller-manager`, `kube-scheduler`, **and** a local `etcd` member on the same server. It requires fewer machines (minimum 3 nodes), though losing a node loses both a control-plane instance and an `etcd` member.
- **External `etcd` topology:** Dedicated servers run only `etcd` (minimum 3), while separate control-plane servers run `kube-apiserver` and controllers. This decouples storage failures from API server failures at the cost of extra servers (minimum 6 nodes).

In **both** topologies, two HA rules always apply:
1. **API Load Balancer (`:6443`) + `--control-plane-endpoint`:** Put a TCP load balancer (like HAProxy, NGINX, or a cloud NLB) on port `6443` in front of all control-plane nodes. Initialize the first control plane with `--control-plane-endpoint` and `--upload-certs` (which uploads encrypted cluster certs for 2 hours so extra control-plane nodes can join automatically):
   ```bash
   sudo kubeadm init \
     --control-plane-endpoint="k8s-api.example.com:6443" \
     --upload-certs --pod-network-cidr=10.244.0.0/16
   ```
   Additional control-plane nodes join using the printed `kubeadm join ... --control-plane --certificate-key <key>` command.
2. **Odd-Number Raft Quorum (`2n+1`):** Because `etcd` uses Raft consensus, you must run an **odd** number of `etcd` members: **3 nodes** tolerate 1 failure (`quorum = 2`); **5 nodes** tolerate 2 failures (`quorum = 3`). Running **2** control-plane nodes is *worse* than 1—losing either node breaks quorum (`2/2` required) and halts all cluster writes!

### 3. The Kubernetes Version Skew Policy (Why Order Matters)
You can only upgrade **one minor version at a time** (for example, `1.30.x` -> `1.31.x`, never `1.30` -> `1.32` in one jump). Before moving to a new minor release on Debian/Ubuntu, also update the minor version URL in `/etc/apt/sources.list.d/kubernetes.list` (for example, `v1.30` -> `v1.31`). Within a minor upgrade, you must upgrade in this exact order:

1. **First Control-Plane Node** (`kubeadm` -> `kubeadm upgrade apply` -> `drain` -> `kubelet`/`kubectl` -> `uncordon`)
2. **Additional Control-Plane Nodes** (`kubeadm` -> `kubeadm upgrade node` -> `drain` -> `kubelet`/`kubectl` -> `uncordon`)
3. **Worker Nodes, one at a time** (`drain` from control plane -> `kubeadm` -> `kubeadm upgrade node` -> `kubelet`/`kubectl` -> `uncordon` from control plane)

Why control plane first? Because <mark class="attn-highlight">`kube-apiserver` must always be at the highest version</mark> in the cluster. If you upgrade a worker's `kubelet` to `1.31` while `kube-apiserver` is still `1.30`, you violate the version skew policy and risk API incompatibilities.

### 4. Step-by-Step: Upgrading the Control-Plane Node
Suppose our cluster is on `1.30.4` and the CKA task asks us to upgrade to `1.31.2` (always check the exact version requested in the exam prompt!).

1. **Update the Kubernetes apt repo and upgrade `kubeadm` on the control-plane node:**
   ```bash
   sudo sed -i 's/v1.30/v1.31/g' /etc/apt/sources.list.d/kubernetes.list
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
   sudo apt-get update
   sudo apt-get install -y kubelet=1.31.2-1.1 kubectl=1.31.2-1.1
   sudo apt-mark hold kubelet kubectl
   sudo systemctl daemon-reload
   sudo systemctl restart kubelet
   ```

6. **Uncordon the control-plane node:**
   ```bash
   kubectl uncordon controlplane
   ```

### 5. Step-by-Step: Upgrading a Worker Node Safely
Worker nodes host our **Online Order System** (`ecommerce` with 3 replicas, and `customer-db` protected by `customer-db-pdb`). Never SSH into a worker and reboot it blindly!

1. **Drain the worker node from the control plane:**
   ```bash
   kubectl drain worker-1 --ignore-daemonsets --delete-emptydir-data
   ```
   - `--ignore-daemonsets` is almost always required because `DaemonSet` Pods (like `kube-proxy` and your CNI agent) are pinned to every node and cannot be evicted by `drain`.
   - `--delete-emptydir-data` allows `drain` to evict Pods that use temporary `emptyDir` scratch volumes.

2. **SSH into `worker-1`, update the apt repo, upgrade `kubeadm`, run `kubeadm upgrade node`, and upgrade `kubelet`/`kubectl`:**
   ```bash
   sudo sed -i 's/v1.30/v1.31/g' /etc/apt/sources.list.d/kubernetes.list
   sudo apt-mark unhold kubeadm
   sudo apt-get update && sudo apt-get install -y kubeadm=1.31.2-1.1
   sudo apt-mark hold kubeadm

   sudo kubeadm upgrade node

   sudo apt-mark unhold kubelet kubectl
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

### 6. Control-Plane Certificate Management (`kubeadm certs`)
By default, `kubeadm` client and serving TLS certificates under `/etc/kubernetes/pki/` expire after **1 year** (while the root CA lasts 10 years). Running `kubeadm upgrade apply` automatically renews control-plane certificates—but if a cluster has not been upgraded recently, expired certs will break `kubectl` and `kube-apiserver`!

Always know these two `kubeadm certs` commands for production and the CKA exam:

```bash
# 1. Inspect expiration dates of all control-plane certificates
sudo kubeadm certs check-expiration

# 2. Renew all control-plane certificates (apiserver, etcd, front-proxy, etc.)
sudo kubeadm certs renew all

# 3. Restart control-plane Static Pods (or restart kubelet) & refresh admin.conf
sudo systemctl restart kubelet
sudo cp /etc/kubernetes/admin.conf $HOME/.kube/config
```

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
  serviceName: customer-db-headless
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

### The 4 File-Connection Chains Map During Node Drain

```
[1] Traffic (Workload & PDB Chain)
  Deployment (ecommerce, 3 replicas) -> labels: app=ecommerce
     └──> ecommerce-pdb (minAvailable: 2)
  StatefulSet (customer-db, 2 replicas) -> serviceName: customer-db-headless
     └──> customer-db-pdb (minAvailable: 1)

[2] Config/Secret & [4] Identity (Control-Plane Upgrade & Certs)
  kubeadm upgrade plan -> kubeadm upgrade apply v1.31.2
     └──> Updates /etc/kubernetes/manifests/*.yaml & renews PKI certs
  Worker Node: kubeadm upgrade node -> install kubelet -> restart kubelet
     └──> kubectl uncordon worker-1 (Node Ready at v1.31.2)

[3] Storage & Eviction Safety (Drain Chain)
  kubectl drain worker-1 --ignore-daemonsets --delete-emptydir-data
     ├──> Marks node SchedulingDisabled (cordon)
     ├──> Calls Eviction API (respects PDBs before evicting Pods)
     └──> Skips DaemonSet Pods & Static Pods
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
   - **Why it breaks production:** Kubernetes rejects any `PodDisruptionBudget` that specifies **both** `minAvailable` and `maxUnavailable` at the same time (<mark class="attn-highlight">`minAvailable` and `maxUnavailable` are mutually exclusive</mark>). Furthermore, if `customer-db` only has 2 replicas and you set `minAvailable: 2`, **zero** disruptions are allowed (`ALLOWED DISRUPTIONS: 0`), which permanently freezes `kubectl drain`!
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
| Check control-plane certificate expiration dates | `sudo kubeadm certs check-expiration` |
| Renew all control-plane TLS certificates | `sudo kubeadm certs renew all` |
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

### Task 2: `kubeadm` Upgrade Readiness, Cert Expiration & Join Token (Target: 6 Minutes)
- **Context:** You are preparing to add a new worker node and audit a `kubeadm` control plane before upgrading.
- **Requirements:**
  1. On a `kubeadm` cluster, check the current `kubeadm` version and run `kubeadm upgrade plan` (or `kubectl version -o yaml` on single-binary/kind labs) and save the cluster `gitVersion` lines to `/tmp/cluster-version.txt`.
  2. Inspect `/etc/kubernetes/manifests/` (on a `kubeadm` node) and record the list of Static Pod manifest filenames into `/tmp/static-manifests.txt`, and check certificate expiration dates with `sudo kubeadm certs check-expiration`.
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
kubectl version -o yaml | grep gitVersion > /tmp/cluster-version.txt
cat /tmp/cluster-version.txt

# 2. List Static Pod manifests & check cert expiration on control plane
ls -1 /etc/kubernetes/manifests/ > /tmp/static-manifests.txt
cat /tmp/static-manifests.txt
# Expected: etcd.yaml, kube-apiserver.yaml,
#           kube-controller-manager.yaml, kube-scheduler.yaml
sudo kubeadm certs check-expiration

# 3. Generate a fresh join command (valid 24h)
sudo kubeadm token create --print-join-command
```
</div>
