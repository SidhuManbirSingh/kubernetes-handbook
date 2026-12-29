# Day 24: Control Plane & Node Troubleshooting Playbook — Broken kubelet, Static Pods & Expired Certificates

**CKA Exam Domain:** Troubleshooting / Cluster Architecture, Installation & Configuration (55% Combined Weight)  
**Online Order System Focus:** Recovering a `NotReady` Worker Node running `ecommerce` and `cybercheck`, fixing broken Control Plane static Pod manifests (`kube-apiserver` / `kube-scheduler`), and diagnosing expired TLS certificates so `order-system` workloads stay online.

---

## Section A: Before You Read — Plain-English Keywords

Before we SSH into a broken Node or touch `/etc/kubernetes/manifests/`, let us define every Control Plane and Node term in plain English.

| Keyword | Plain-English Meaning |
|---|---|
| **kubelet** | The Node-level systemd service (`systemctl status kubelet`) on every Worker and Control Plane machine. It starts containers and reports Node health to `kube-apiserver`. |
| **NotReady (Node Status)** | A Node that stopped sending heartbeats to `kube-apiserver`. Pods on it go `Unknown` or `Terminating`, and new `order-system` Pods cannot schedule there. |
| **Static Pod** | A Pod managed directly by `kubelet` from a YAML file in `/etc/kubernetes/manifests/`—without `kube-apiserver` or a `Deployment`. Control Plane brains (`kube-apiserver`, `etcd`, `kube-scheduler`, `kube-controller-manager`) run as Static Pods. |
| **staticPodPath** | The folder path inside `/var/lib/kubelet/config.yaml` (usually `/etc/kubernetes/manifests`) that `kubelet` watches for Static Pod YAML files. |
| **systemd (systemctl / journalctl)** | The Linux operating system service manager. Because `kubelet` runs directly on the Linux host (not inside Kubernetes), you debug it with `systemctl` and `journalctl -u kubelet`. |
| **containerd / crictl** | The container runtime underneath `kubelet`. When `kube-apiserver` is down, `kubectl` stops working—so you use `crictl ps` and `crictl logs` to inspect Control Plane containers directly! |
| **TLS Certificate** | A digital ID card proving who `kube-apiserver`, `etcd`, and `kubelet` are. `kubeadm` issues certificates that expire (typically after 1 year). |
| **kubeadm certs check-expiration** | The built-in `kubeadm` command that lists every Control Plane certificate and how many days remain before it expires. |
| **kubeconfig (`/etc/kubernetes/admin.conf`)** | The login file `kubectl` uses to connect to `kube-apiserver`. If the API server is down or its cert expired, `kubectl` prints `The connection to the server ... was refused` or `x509: certificate has expired`. |

---

## Section B: The Big Picture & Everyday Analogy

When a single Pod crashes in `order-system`, `kubectl` is always there to help you. When the **Worker Node** or **Control Plane** breaks, `kubectl` itself may stop responding, and you must step down one layer onto the Linux machine itself.

Picture **an airport control tower and its runway crews**:

1. **`kubelet` is the runway crew chief on each Node.** Even if the control tower (`kube-apiserver`) is busy, the runway crew chief (`kubelet`) keeps local planes (`ecommerce` and `cybercheck` Pods) running. If the crew chief passes out (`systemctl stop kubelet` or a typo in `/var/lib/kubelet/config.yaml`), the tower marks that runway **`NotReady`**, and no new flights can land there.
2. **Static Pods are emergency generators wired directly to the crew chief.** Who starts the control tower (`kube-apiserver`) before the control tower is even running? `kubelet` does! `kubelet` watches one special folder—`/etc/kubernetes/manifests/`—and automatically starts any YAML file inside it. If an engineer makes a typo in `kube-apiserver.yaml` or `kube-scheduler.yaml`, `kubectl` cannot fix it because the tower is dark; you must edit the file on disk, and `kubelet` immediately restarts the Static Pod.
3. **Expired TLS Certificates are expired airport security badges.** Every morning, `kubelet`, `kube-scheduler`, and `kubectl` show their digital ID badges (`x509` certificates) to `kube-apiserver`. If those badges expired yesterday, the doors lock (`x509: certificate has expired or is not yet valid`), even though every process is technically running.
4. **`crictl` is your walkie-talkie when the phone system (`kubectl`) is dead.** When `kube-apiserver` refuses connections, `kubectl logs` fails. Walking onto the Control Plane node and running `crictl ps -a` and `crictl logs <container-id>` lets you read `kube-apiserver` or `etcd` crash logs directly from `containerd`.

In our **Online Order System**, if Worker Node `worker-01` goes `NotReady`, `ecommerce` Pods become unreachable; if `kube-scheduler` crashes, new `shipping` Pods stay `Pending` forever. Knowing how to move calmly from `kubectl` -> `systemctl` -> `journalctl` -> `/etc/kubernetes/manifests/` -> `crictl` is the #1 skill that separates senior Kubernetes administrators from everyone else.

---

## Section C: Deep-Dive Textbook Walkthrough

Control Plane and Node failures always show up on the CKA exam because they test whether you understand what runs **inside** Kubernetes versus **underneath** Kubernetes.

### 1. Diagnosing a `NotReady` Node (Broken `kubelet`)
Suppose `kubectl get nodes` shows `worker-01   NotReady`, and `order-system` Pods on `worker-01` are stuck in `Terminating` or `Unknown`. Follow this exact checklist after SSHing into `worker-01`:

1. **Check Node Conditions before SSHing:**
   ```bash
   kubectl describe node worker-01 | grep -A 8 "Conditions:"
   ```
   Look for `DiskPressure=True`, `MemoryPressure=True`, or `PIDPressure=True` (indicating a full root filesystem or exhausted RAM on the Node, which you verify via `df -h` and `free -m` on the Node) alongside `Ready=False` or `Unknown`.
2. **Check if `containerd` and `kubelet` are running:**
   ```bash
   sudo systemctl status containerd
   sudo systemctl status kubelet
   ```
   If `containerd` is stopped (`inactive (dead)`), `kubelet` cannot talk to the container runtime socket (`/run/containerd/containerd.sock`) and marks the Node `NotReady`. Start and enable `containerd` first (`sudo systemctl enable --now containerd`), then check `kubelet`!
3. **Read `kubelet`'s Linux logs:**
   ```bash
   sudo journalctl -u kubelet -n 50 --no-pager
   ```
   Look for clear error lines such as:
   - `failed to load kubelet config file, path: /var/lib/kubelet/config.yaml` (typo or wrong `staticPodPath` / invalid YAML).
   - `misconfiguration: kubelet cgroup driver: "cgroupfs" is different from docker/containerd` (cgroup driver mismatch).
   - `unable to load client CA file` (wrong certificate path in `/etc/kubernetes/kubelet.conf`).
4. **Fix, reload, and restart:**
   After fixing `/var/lib/kubelet/config.yaml` or `/etc/systemd/system/kubelet.service.d/10-kubeadm.conf`, always run:
   ```bash
   sudo systemctl daemon-reload
   sudo systemctl restart kubelet
   ```
   Within 10–20 seconds, `kubectl get nodes` flips back to `Ready`.

### 2. Diagnosing Broken Static Pods (`kube-apiserver`, `kube-scheduler`, `etcd`)
Remember: Static Pods in `/etc/kubernetes/manifests/` **cannot** be edited with `kubectl edit`! Even if you delete a Static Pod with `kubectl delete pod kube-scheduler-controlplane -n kube-system`, `kubelet` immediately recreates it from the file on disk.

When `kube-scheduler` or `kube-controller-manager` is in `CrashLoopBackOff`:
1. Run `kubectl describe pod kube-scheduler-controlplane -n kube-system` (or `crictl ps -a` if `kube-apiserver` itself is down).
2. Inspect `/etc/kubernetes/manifests/kube-scheduler.yaml` on the Control Plane node. Common exam bugs include:
   - A typo in `spec.containers[0].command` (e.g., `--bind-address` misspelled or wrong `--kubeconfig` path).
   - A wrong `image` tag (e.g., `registry.k8s.io/kube-scheduler:v1.31.99-typo`).
   - A broken `hostPath` volume mount (pointing to `/etc/kubernetes/scheduler.conf-wrong`).
3. Edit the YAML file in `/etc/kubernetes/manifests/` and save it. `kubelet` watches that directory and restarts the Static Pod automatically within seconds—you do **not** need to run `kubectl apply`!

**Pro Tip:** <mark class="attn-highlight">Never leave `.bak` files inside `/etc/kubernetes/manifests/`</mark>! `kubelet` tries to run **every** file in that directory as a Pod. Move backups to `/tmp/` or `/root/`.

### 3. When `kube-apiserver` Is Down: Using `crictl`
If `kubectl get nodes` returns `The connection to the server 10.0.0.10:6443 was refused`, `kube-apiserver` is not running. On the Control Plane node:
```bash
sudo crictl ps -a | grep kube-apiserver
sudo crictl logs <CONTAINER_ID>
```
Once you fix `/etc/kubernetes/manifests/kube-apiserver.yaml` (for example, fixing an invalid `--etcd-servers` flag or `--client-ca-file` path), watch `crictl ps` until `kube-apiserver` is `Running`, then test `kubectl get nodes` again.

### 4. Diagnosing and Renewing Expired Certificates
If `kubectl` fails with `Unable to connect to the server: x509: certificate has expired or is not yet valid`, check all Control Plane certificate dates on the Control Plane node:
```bash
sudo kubeadm certs check-expiration

# Inspect an individual cert's exact NotBefore / NotAfter dates with openssl
sudo openssl x509 -in /etc/kubernetes/pki/apiserver.crt -noout -dates
```
To renew all Control Plane certificates safely:
```bash
sudo kubeadm certs renew all
```
**Crucial final step:** <mark class="attn-highlight">Restart Static Pods after `kubeadm certs renew all`</mark>, because `kube-apiserver`, `kube-controller-manager`, `kube-scheduler`, and `etcd` still hold the *old* certificates in memory! Restart them by temporarily moving their manifests out of `/etc/kubernetes/manifests/` and back in (or restarting `kubelet` + `crictl` containers), and copy the updated `/etc/kubernetes/admin.conf` to `~/.kube/config`.

<div class="callout-interview">
<strong>Hire-Ready Interview Signal:</strong> If an interviewer asks <em>"<code>kubectl</code> returns <code>connection refused</code> on port 6443—how do you debug the cluster when the API server is completely dead?"</em>, answer: SSH to the Control Plane node, check <code>systemctl status kubelet</code> and <code>journalctl -u kubelet</code> first, then use <code>crictl ps -a</code> and <code>crictl logs</code> to inspect the <code>kube-apiserver</code> and <code>etcd</code> containers directly, and fix any broken flags or volume paths inside <code>/etc/kubernetes/manifests/kube-apiserver.yaml</code>.
</div>

---

## Section D: Multi-File Code Walkthrough & Connection Map

Let us inspect the **healthy** Control Plane and Node configuration manifests in `labs/day-24/working/`, showing how `kubelet` config, Static Pod manifests (`kube-apiserver` and `kube-scheduler`), and `order-system` workloads connect.

### File 1: `00-kubelet-config.yaml` (Host path: `/var/lib/kubelet/config.yaml`)
```yaml
apiVersion: kubelet.config.k8s.io/v1beta1
kind: KubeletConfiguration
cgroupDriver: systemd                    # [LINK A] Must match containerd cgroup
staticPodPath: /etc/kubernetes/manifests # [LINK B] Folder kubelet watches
clusterDNS:
  - 10.96.0.10                           # CoreDNS ClusterIP
clusterDomain: cluster.local
authentication:
  x509:
    clientCAFile: /etc/kubernetes/pki/ca.crt  # [LINK C] Matches cluster CA
```

### File 2: `01-kube-apiserver-static.yaml` (Abbreviated excerpt; host path: `/etc/kubernetes/manifests/kube-apiserver.yaml`)
```yaml
apiVersion: v1
kind: Pod
metadata:
  name: kube-apiserver
  namespace: kube-system                 # [LINK B] Managed by kubelet StaticPod
  labels:
    component: kube-apiserver
    tier: control-plane
spec:
  hostNetwork: true                      # Binds directly to node port 6443
  containers:
    - name: kube-apiserver
      image: registry.k8s.io/kube-apiserver:v1.31.0
      command:
        - kube-apiserver
        - --advertise-address=10.0.0.10
        - --client-ca-file=/etc/kubernetes/pki/ca.crt  # [LINK C] Cluster CA
        - --etcd-servers=https://127.0.0.1:2379        # Connects to local etcd
        - --secure-port=6443             # [LINK D] Port used by kubeconfig
      volumeMounts:
        - name: k8s-certs
          mountPath: /etc/kubernetes/pki # [LINK C] Mounts host PKI certs
          readOnly: true
  volumes:
    - name: k8s-certs
      hostPath:
        path: /etc/kubernetes/pki        # [LINK C] Host certificate folder
        type: DirectoryOrCreate
```

### File 3: `02-kube-scheduler-static.yaml` (Host path: `/etc/kubernetes/manifests/kube-scheduler.yaml`)
```yaml
apiVersion: v1
kind: Pod
metadata:
  name: kube-scheduler
  namespace: kube-system                 # [LINK B] Static Pod in kube-system
  labels:
    component: kube-scheduler
    tier: control-plane
spec:
  hostNetwork: true
  containers:
    - name: kube-scheduler
      image: registry.k8s.io/kube-scheduler:v1.31.0
      command:
        - kube-scheduler
        - --authentication-kubeconfig=/etc/kubernetes/scheduler.conf  # [LINK D]
        - --authorization-kubeconfig=/etc/kubernetes/scheduler.conf   # [LINK D]
        - --kubeconfig=/etc/kubernetes/scheduler.conf                 # [LINK D]
        - --leader-elect=true
      volumeMounts:
        - name: kubeconfig
          mountPath: /etc/kubernetes/scheduler.conf  # [LINK D]
          readOnly: true
  volumes:
    - name: kubeconfig
      hostPath:
        path: /etc/kubernetes/scheduler.conf         # [LINK D]
        type: FileOrCreate
```

### File 4: `03-order-system-canary.yaml`
```yaml
apiVersion: v1
kind: Pod
metadata:
  name: shipping-health-check
  namespace: order-system                # Placed onto Ready Nodes by scheduler
  labels:
    app: shipping
spec:
  containers:
    - name: shipping-api
      image: nginx:1.27-alpine
      ports:
        - containerPort: 8082            # Canonical shipping port
```

### The 4 File-Connection Chains Map

Trace these four links to see how the Linux host (`kubelet` + `containerd`), Static Pods, PKI certificates, and `order-system` scheduling depend on each other:

```text
[00-kubelet-config.yaml]                 [01-kube-apiserver-static.yaml]
  cgroupDriver: systemd   <==[LINK A]==>   containerd SystemdCgroup = true
  staticPodPath: /etc/... <==[LINK B]==>   Static Pods in /etc/kubernetes/manifests
  clientCAFile: .../ca.crt <==[LINK C]==>  --client-ca-file & hostPath /pki
                                             |
[02-kube-scheduler-static.yaml]              | [LINK D] :6443 API endpoint
  --kubeconfig: scheduler.conf <==[LINK D]===+
  (watches Pending Pods)                     |
       |                                     v
       +=======(schedules onto Ready Node)==> [03-order-system-canary.yaml]
                                                shipping-health-check (order-system)
```

---

## Section E: "Review the AI's Code" Audit Challenge

An AI assistant generated `labs/day-24/ai-audit-broken/control-plane-ai.yaml` while attempting to customize `kubelet` and `kube-scheduler` on a Control Plane node. **Hunt for 3 critical Control Plane / Node bugs before reading the Answer Key.**

```yaml
apiVersion: kubelet.config.k8s.io/v1beta1
kind: KubeletConfiguration
cgroupDriver: cgroupfs
staticPodPath: /etc/kubernetes/static-pods-typo
clusterDNS:
  - 10.96.0.10
---
apiVersion: v1
kind: Pod
metadata:
  name: kube-scheduler
  namespace: kube-system
  labels:
    component: kube-scheduler
    tier: control-plane
spec:
  hostNetwork: true
  containers:
    - name: kube-scheduler
      image: registry.k8s.io/kube-scheduler:v1.31.0
      command:
        - kube-scheduler
        - --kubeconfig=/etc/kubernetes/scheduler.conf-missing
        - --leader-elect=true
      volumeMounts:
        - name: kubeconfig
          mountPath: /etc/kubernetes/scheduler.conf
          readOnly: true
  volumes:
    - name: kubeconfig
      hostPath:
        path: /etc/kubernetes/scheduler.conf
        type: FileOrCreate
```

### Audit Answer Key (3 Production Bugs Caught)

1. **Bug 1 — `kubelet` Cgroup Driver Mismatch (`cgroupfs` vs. `systemd`):**
   - **Where:** `KubeletConfiguration.cgroupDriver: cgroupfs`.
   - **Why it breaks production:** Modern `containerd` nodes use `SystemdCgroup = true`. A mismatched `cgroupDriver` causes `kubelet` to crash-loop on startup (`misconfiguration: kubelet cgroup driver: "cgroupfs" is different from containerd`), leaving the Node **`NotReady`** and stranding `order-system` Pods.
   - **How to fix it:** Set `cgroupDriver: systemd` and run `systemctl restart kubelet`.

2. **Bug 2 — Wrong `staticPodPath` (`/etc/kubernetes/static-pods-typo`):**
   - **Where:** `KubeletConfiguration.staticPodPath: /etc/kubernetes/static-pods-typo`.
   - **Why it breaks production:** `kubelet` stops watching `/etc/kubernetes/manifests/`, so Control Plane Static Pods (`kube-apiserver`, `etcd`, `kube-scheduler`, `kube-controller-manager`) vanish or never restart!
   - **How to fix it:** Restore `staticPodPath: /etc/kubernetes/manifests`.

3. **Bug 3 — Broken `--kubeconfig` Flag in `kube-scheduler` Static Pod:**
   - **Where:** `kube-scheduler` passes `--kubeconfig=/etc/kubernetes/scheduler.conf-missing`, while the `volumeMount` mounts `/etc/kubernetes/scheduler.conf`.
   - **Why it breaks production:** `kube-scheduler` crashes immediately (`CrashLoopBackOff`) with `stat /etc/kubernetes/scheduler.conf-missing: no such file or directory`. Any new Pod in `order-system` (such as `shipping` or `ecommerce`) stays **`Pending` forever**.
   - **How to fix it:** Fix the flag in `/etc/kubernetes/manifests/kube-scheduler.yaml` to `--kubeconfig=/etc/kubernetes/scheduler.conf`.

---

## Section F: CKA Exam Speed & Inspection Toolkit

On the CKA exam, always check whether you are on the **jump host** or SSHed into the broken **Control Plane / Worker Node** before running `systemctl` or `crictl`.

### Fast Node & Control Plane Triage Commands

| Goal | Command |
|---|---|
| Check Node status and K8s version | `kubectl get nodes -o wide` |
| See why a Node is `NotReady` (conditions & taints) | `kubectl describe node <node-name>` |
| Check `kubelet` & `containerd` systemd status on the Node | `sudo systemctl status containerd kubelet` |
| Read last 50 `kubelet` log lines on the Node | `sudo journalctl -u kubelet -n 50 --no-pager` |
| List Static Pods & containers when API is down | `sudo crictl ps -a` |
| Read logs of a crashed Control Plane container | `sudo crictl logs <container-id>` |
| Check all Control Plane TLS cert expiration dates | `sudo kubeadm certs check-expiration` |
| Check a specific cert's exact expiration dates | `sudo openssl x509 -in /etc/kubernetes/pki/apiserver.crt -noout -dates` |
| Renew all Control Plane TLS certificates | `sudo kubeadm certs renew all` |

### Fast Recovery Shortcuts

```bash
# 1. Reload systemd and restart kubelet after fixing config.yaml
sudo systemctl daemon-reload && sudo systemctl restart kubelet

# 2. Check Control Plane Static Pods in kube-system
kubectl get pods -n kube-system -l tier=control-plane

# 3. Recreate Static Pods after cert renewal (move out, wait 5s, move back)
sudo mkdir -p /tmp/k8s-manifests-bak/
sudo mv /etc/kubernetes/manifests/*.yaml /tmp/k8s-manifests-bak/
sleep 5
sudo mv /tmp/k8s-manifests-bak/*.yaml /etc/kubernetes/manifests/
```

---

## Section G: End-of-Day CKA Practice Exam Questions (2 Tasks)

Practice diagnosing and recovering a `NotReady` Node and a broken Control Plane Static Pod under exam time pressure.

### Task 1: Recover a `NotReady` Worker Node Running `order-system` (Target: 7 Minutes)
- **Context:** Worker Node `worker-01` is reporting `NotReady`, and `ecommerce` Pods cannot schedule onto it.
- **Requirements:**
  1. SSH into `worker-01`, inspect `systemctl status kubelet` and `journalctl -u kubelet`, and identify the configuration error in `/var/lib/kubelet/config.yaml` (e.g., wrong `cgroupDriver` or broken `staticPodPath`).
  2. Fix `/var/lib/kubelet/config.yaml`, restart `kubelet`, and verify `kubelet` is `active (running)`.
  3. Return to the main node and confirm `kubectl get nodes` shows `worker-01` as `Ready`.

### Task 2: Fix Broken `kube-scheduler` Static Pod & Verify `order-system` Scheduling (Target: 7 Minutes)
- **Context:** New Pods in `order-system` (such as `shipping-health-check`) are stuck in `Pending` because `kube-scheduler` is failing.
- **Requirements:**
  1. Inspect `kube-scheduler` in `kube-system` (or via `crictl ps -a` on the Control Plane node).
  2. Fix the broken `--kubeconfig` path inside `/etc/kubernetes/manifests/kube-scheduler.yaml`.
  3. Confirm `kube-scheduler` reaches `Running (1/1)` and deploy `labs/day-24/working/03-order-system-canary.yaml` to prove `shipping-health-check` schedules and reaches `Running` in `order-system`.

---

### Solution & Verification

<div class="callout-solution">
<strong>Task 1 Solution & Verification:</strong>

```bash
# On the broken worker node (e.g., ssh worker-01):
sudo systemctl status kubelet
sudo journalctl -u kubelet -n 40 --no-pager

# Fix /var/lib/kubelet/config.yaml (cgroupDriver & staticPodPath)
sudo sed -i 's/cgroupDriver: cgroupfs/cgroupDriver: systemd/' /var/lib/kubelet/config.yaml
sudo systemctl daemon-reload
sudo systemctl restart kubelet
sudo systemctl enable kubelet

# Back on the control host:
kubectl get nodes
# Expected: worker-01   Ready   <none>   ...
```
</div>

<div class="callout-solution">
<strong>Task 2 Solution & Verification:</strong>

```bash
# 1. Check kube-scheduler status
kubectl get pods -n kube-system -l component=kube-scheduler
kubectl describe pod -n kube-system -l component=kube-scheduler

# 2. On the Control Plane node, fix kube-scheduler.yaml:
sudo sed -i 's|scheduler.conf-missing|scheduler.conf|g' \
  /etc/kubernetes/manifests/kube-scheduler.yaml

# 3. Wait for kubelet to restart kube-scheduler, then test scheduling
kubectl wait --for=condition=Ready pod -l component=kube-scheduler \
  -n kube-system --timeout=60s
kubectl apply -f labs/day-24/working/03-order-system-canary.yaml
kubectl wait --for=condition=Ready pod/shipping-health-check -n order-system --timeout=60s
kubectl get pod shipping-health-check -n order-system -o wide
```
</div>
