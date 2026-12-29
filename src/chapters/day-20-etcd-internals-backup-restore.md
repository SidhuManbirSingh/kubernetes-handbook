# Day 20: etcd Internals, Snapshot Backups & Disaster Recovery Restores

**CKA Exam Domain:** Cluster Architecture, Installation & Configuration (25%)  
**Online Order System Focus:** Backing up and restoring the entire `order-system` state (`ecommerce`, `customer-db`, `cc-api-creds`) via `/etc/kubernetes/manifests/etcd.yaml`, `/etc/kubernetes/pki/etcd/`, `etcdctl snapshot save`, and `etcdutl snapshot restore --data-dir=/var/lib/etcd-restored`.

---

## Section A: Before You Read — Plain-English Keywords

Before we touch the cluster's brain, let us define every `etcd` backup and restore term in plain English.

| Keyword | Plain-English Meaning |
|---|---|
| **`etcd`** | Kubernetes' distributed key-value database. Every Pod, Deployment, Secret, and RBAC rule in `order-system` is stored inside `etcd`. |
| **Static Pod Manifest (`/etc/kubernetes/manifests/etcd.yaml`)** | The YAML file on the control-plane node that `kubelet` watches to run `etcd` directly—no `kube-apiserver` required to start it. |
| **Data Directory (`/var/lib/etcd`)** | The folder on the control-plane node's disk where `etcd` stores its live database files. |
| **PKI Certificates (`/etc/kubernetes/pki/etcd/`)** | The TLS identity files (`ca.crt`, `server.crt`, `server.key`) that prove you are authorized to talk to `etcd` and encrypt traffic. |
| **Raft Consensus** | The voting protocol `etcd` uses in multi-node clusters so all `etcd` members agree on the exact same cluster state without split-brain. |
| **Quorum** | The strict majority (`N/2 + 1`) of `etcd` members that must be healthy for writes to succeed (2 out of 3, or 3 out of 5). |
| **`ETCDCTL_API=3`** | An environment variable telling `etcdctl` to use the modern v3 API (required on older `etcdctl` builds; default in v3.5+). |
| **`etcdctl snapshot save`** | Takes a point-in-time, crash-consistent backup file (for example, `/opt/etcd-backup.db`) from a live `etcd` server. |
| **`etcdutl snapshot restore`** | Converts a `.db` snapshot file into a brand-new `etcd` data directory on disk (`--data-dir=/var/lib/etcd-restored`). |
| **`--endpoints=https://127.0.0.1:2379`** | The network address and client port where `etcd` listens for `kube-apiserver` and `etcdctl` requests. |
| **`hostPath` Volume** | A Pod volume that mounts a real folder from the host node (`/var/lib/etcd-restored`) directly into the `etcd` container (`/var/lib/etcd`). |

---

## Section B: The Big Picture & Everyday Analogy

If `kube-apiserver` is the receptionist of Kubernetes, **`etcd` is the master ledger book** where every single record is written. If you lose `etcd` without a backup, Kubernetes forgets every Deployment, Service, Secret, and Namespace you ever created.

To understand `etcd` backups and restores without panic, picture **a bank's master vault ledger**:

1. **Every change in `order-system` is a line in the ledger.** Creating `ecommerce`, storing `cc-api-creds`, or adding `customer-db-pdb` is written into `etcd` at `/var/lib/etcd`.
2. **Only the vault manager (`kube-apiserver`) has the keys.** To read or snapshot the ledger directly, you must show the vault's three security badges from `/etc/kubernetes/pki/etcd/`: the bank's stamp (`ca.crt`), your ID card (`server.crt`), and your secret signature (`server.key`).
3. **A snapshot (`etcdctl snapshot save`) is a verified photocopy of the ledger.** You can take this photocopy while the bank stays open, without stopping `ecommerce` or `customer-db`.
4. **A restore (`etcdutl snapshot restore`) is opening a brand-new vault room.** You never overwrite the broken `/var/lib/etcd` folder while `etcd` is running. Instead, you unpack the photocopy into a fresh folder (`/var/lib/etcd-restored`), update the vault address in `/etc/kubernetes/manifests/etcd.yaml`, and let `kubelet` automatically restart `etcd` pointing at the clean ledger!

---

## Section C: Deep-Dive Textbook Walkthrough

Let us trace every detail of how `etcd` runs on a `kubeadm` cluster and how to execute a 100% reliable backup and restore on the CKA exam.

### 1. Where `etcd` Lives on a `kubeadm` Control Plane
On a `kubeadm` cluster, `etcd` runs as a **Static Pod** named `etcd-<node-name>` in namespace `kube-system`. Because `kubelet` manages it directly from `/etc/kubernetes/manifests/etcd.yaml`, you can inspect all flags and certificate paths in two ways:

1. **Read the manifest directly on the control-plane node:**
   ```bash
   sudo cat /etc/kubernetes/manifests/etcd.yaml
   ```
2. **Or describe the running Pod via `kubectl`:**
   ```bash
   kubectl describe pod -n kube-system etcd-controlplane
   ```

Inside `etcd.yaml`, look for these four critical items:
- `--listen-client-urls=https://127.0.0.1:2379,...` (the endpoint to snapshot)
- `--trusted-ca-file=/etc/kubernetes/pki/etcd/ca.crt` (becomes `--cacert`)
- `--cert-file=/etc/kubernetes/pki/etcd/server.crt` (becomes `--cert`)
- `--key-file=/etc/kubernetes/pki/etcd/server.key` (becomes `--key`)
- `volumes` -> `name: etcd-data` -> `hostPath.path: /var/lib/etcd` (the live data directory)

*(CKA Exam Tip — External `etcd`: If `etcd` runs on a separate server instead of a local Static Pod, `/etc/kubernetes/manifests/etcd.yaml` will not exist on the control plane. Instead, read `--etcd-servers`, `--etcd-cafile`, `--etcd-certfile`, and `--etcd-keyfile` inside `/etc/kubernetes/manifests/kube-apiserver.yaml`!)*

### 2. Taking a Snapshot Backup (`etcdctl snapshot save`)
Taking a snapshot does **not** interrupt traffic to `order-system`. Always pass all three TLS flags (`--cacert`, `--cert`, `--key`) and the `--endpoints` flag:

```bash
sudo ETCDCTL_API=3 etcdctl \
  --endpoints=https://127.0.0.1:2379 \
  --cacert=/etc/kubernetes/pki/etcd/ca.crt \
  --cert=/etc/kubernetes/pki/etcd/server.crt \
  --key=/etc/kubernetes/pki/etcd/server.key \
  snapshot save /opt/etcd-backup.db
```

Immediately verify the snapshot is valid and non-empty using `etcdutl` (on older nodes where `etcdutl` is not installed, `ETCDCTL_API=3 etcdctl --write-out=table snapshot status` works the same way):

```bash
sudo etcdutl --write-out=table snapshot status /opt/etcd-backup.db
```

You should see a neat table showing `HASH`, `REVISION`, `TOTAL KEYS`, and `TOTAL SIZE`. Never trust a backup you did not verify!

### 3. Restoring from a Snapshot (`etcdutl snapshot restore`)
Suppose someone accidentally deletes namespace `order-system` (wiping out `ecommerce`, `customer-db`, and `cc-api-creds`), and we must restore the cluster back to our `/opt/etcd-backup.db` snapshot.

**Step 1 — Restore the snapshot into a NEW directory:**
Always use a fresh `--data-dir` (such as `/var/lib/etcd-restored`). Never restore directly over `/var/lib/etcd` while `etcd` is running!

```bash
sudo etcdutl snapshot restore /opt/etcd-backup.db \
  --data-dir=/var/lib/etcd-restored
```
*(Note: `etcdutl snapshot restore` is an offline disk operation, so it does **not** need `--endpoints` or TLS certificates!)*

**Step 2 — Update `/etc/kubernetes/manifests/etcd.yaml`:**
Open `/etc/kubernetes/manifests/etcd.yaml` and update the `etcd-data` `hostPath` from `/var/lib/etcd` to `/var/lib/etcd-restored`. <mark class="attn-highlight">Keep `volumeMounts.mountPath` and `--data-dir` as `/var/lib/etcd`</mark>—only the **host** path changes!

**Step 3 — Wait for `kubelet` to restart `etcd` and `kube-apiserver`:**
As soon as you save `/etc/kubernetes/manifests/etcd.yaml`, `kubelet` detects the file change, stops the old `etcd` container, and starts a new `etcd` container mounted to `/var/lib/etcd-restored`. During the 15–30 second restart, `kubectl` commands may briefly return `The connection to the server was refused`—stay calm and wait! If `etcd` does not restart within 30 seconds, check `sudo crictl ps | grep etcd` or trigger a clean reload with `sudo systemctl restart kubelet`.

**Step 4 — Verify `kube-apiserver` and `order-system` are back:**
```bash
kubectl get pods -n kube-system
kubectl get all,pdb,secret -n order-system
```
Watch `etcd` and `kube-apiserver` report `Running`, and watch `ecommerce`, `customer-db`, `customer-db-pdb`, and `cc-api-creds` reappear exactly as they were at snapshot time.

<div class="callout-interview">
<strong>Hire-Ready Interview Signal:</strong> If an interviewer asks, <em>"Why do we restore an etcd snapshot into a new directory like /var/lib/etcd-restored instead of overwriting /var/lib/etcd, and why don't we pass TLS certs to etcdutl snapshot restore?"</em> answer clearly: <strong>"Restoring to a new directory prevents corrupting the live etcd process's open WAL files and gives us a clean rollback path if needed. And etcdutl snapshot restore works purely offline on local disk files—initializing a new member data directory from the .db file—so it never connects to a running etcd server over HTTPS."</strong>
</div>

---

## Section D: Multi-File Code Walkthrough & Connection Map

Let us inspect the canonical `etcd` Static Pod manifest and a test workload in `order-system` so you can trace every volume mount, certificate path, and restore point.

### File 1: `working/etcd-static-pod-reference.yaml`
This mirrors `/etc/kubernetes/manifests/etcd.yaml` on a `kubeadm` control-plane node after pointing `etcd-data` to `/var/lib/etcd-restored`.

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: etcd
  namespace: kube-system
  labels:
    component: etcd
    tier: control-plane
spec:
  hostNetwork: true                    # Uses host's 127.0.0.1:2379 directly
  containers:
    - name: etcd
      image: registry.k8s.io/etcd:3.5.15-0
      command:
        - etcd
        - --cert-file=/etc/kubernetes/pki/etcd/server.crt
        - --key-file=/etc/kubernetes/pki/etcd/server.key
        - --trusted-ca-file=/etc/kubernetes/pki/etcd/ca.crt
        - --client-cert-auth=true      # Rejects clients without valid TLS cert
        - --data-dir=/var/lib/etcd     # Container path (never change this!)
        - --listen-client-urls=https://127.0.0.1:2379
      volumeMounts:
        - mountPath: /var/lib/etcd     # Matches --data-dir inside container
          name: etcd-data
        - mountPath: /etc/kubernetes/pki/etcd
          name: etcd-certs
  volumes:
    - name: etcd-data
      hostPath:
        path: /var/lib/etcd-restored   # Host path updated after restore!
        type: DirectoryOrCreate
    - name: etcd-certs
      hostPath:
        path: /etc/kubernetes/pki/etcd # Host PKI folder for etcd TLS
        type: DirectoryOrCreate
```

### File 2: `working/order-system-state-marker.yaml`
Before taking a practice snapshot, we can place a marker `ConfigMap` in `order-system` to prove our restore brings back exact cluster state.

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: order-backup-marker
  namespace: order-system
data:
  checkpoint: "pre-disaster-verified"  # Should survive delete + etcd restore
  owner: "ecommerce-platform"
```

### The 4 File-Connection Chains Map in `etcd` Backup & Restore

```
[1] Traffic & Control-Plane API
  kubelet watches /etc/kubernetes/manifests/etcd.yaml
     └──> Restarts etcd Pod -> kube-apiserver reconnects on 127.0.0.1:2379

[2] Config/Secret & [4] Identity (PKI TLS Chain)
  hostPath: /etc/kubernetes/pki/etcd ──> mountPath: /etc/kubernetes/pki/etcd
     └──> Provides ca.crt, server.crt, server.key for etcdctl snapshot save

[3] Storage (Data Directory & Snapshot Restore Chain)
  Online:  etcdctl snapshot save /opt/etcd-backup.db
  Offline: etcdutl snapshot restore /opt/etcd-backup.db \
             --data-dir=/var/lib/etcd-restored
     └──> hostPath: /var/lib/etcd-restored ──> mountPath: /var/lib/etcd
            (--data-dir inside container stays /var/lib/etcd!)
```

---

## Section E: "Review the AI's Code" Audit Challenge

After a simulated outage, an AI assistant generated an updated `/etc/kubernetes/manifests/etcd.yaml` to point `etcd` at `/var/lib/etcd-restored`. Inspect `ai-audit-broken/etcd-restore-ai.yaml` carefully—there are **three subtle production bugs** that will crash `etcd` and keep `kube-apiserver` down!

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: etcd
  namespace: default                   # BUG 1? Where do Static Pods live?
spec:
  hostNetwork: true
  containers:
    - name: etcd
      image: registry.k8s.io/etcd:3.5.15-0
      command:
        - etcd
        - --cert-file=/etc/kubernetes/pki/etcd/server.crt
        - --key-file=/etc/kubernetes/pki/etcd/server.key
        - --trusted-ca-file=/etc/kubernetes/pki/etcd/ca.crt
        - --client-cert-auth=true
        - --data-dir=/var/lib/etcd-restored  # BUG 2? Compare with mountPath!
        - --listen-client-urls=https://127.0.0.1:2379
      volumeMounts:
        - mountPath: /var/lib/etcd     # BUG 2! Container path mismatch!
          name: etcd-data
        - mountPath: /etc/kubernetes/pki/etcd
          name: etcd-certs
          readOnly: true
  volumes:
    - name: etcd-data
      hostPath:
        path: /var/lib/etcd            # BUG 3? Still pointing to old dir!
        type: DirectoryOrCreate
    - name: etcd-certs
      hostPath:
        path: /etc/kubernetes/pki/etcd
        type: DirectoryOrCreate
```

### Audit Answer Key (3 Production Bugs Caught)

1. **Bug 1 — Wrong Namespace (`default` Instead of `kube-system`):**
   - **Where:** `metadata.namespace: default`.
   - **Why it breaks production:** Control-plane Static Pods belong in `kube-system` so cluster monitoring, RBAC, and `kubeadm` upgrades can find `etcd`. Putting it in `default` causes confusion and breaks `kubeadm` tooling.
   - **How to fix it:** Set `metadata.namespace: kube-system`.

2. **Bug 2 — <mark class="attn-highlight">`--data-dir` Inside Container Does Not Match `volumeMounts.mountPath`</mark>:**
   - **Where:** `--data-dir=/var/lib/etcd-restored` while `volumeMounts[0].mountPath` is `/var/lib/etcd`.
   - **Why it breaks production:** Inside the container, `etcd` writes to `/var/lib/etcd-restored` (which is ephemeral container storage!), completely ignoring the mounted `hostPath` volume at `/var/lib/etcd`. When the container restarts, all cluster data vanishes!
   - **How to fix it:** Keep `--data-dir=/var/lib/etcd` and `mountPath: /var/lib/etcd` identical. Only change `volumes[0].hostPath.path`.

3. **Bug 3 — `volumes[0].hostPath.path` Still Points to Old `/var/lib/etcd`:**
   - **Where:** `volumes[0].hostPath.path: /var/lib/etcd`.
   - **Why it breaks production:** Even after running `etcdutl snapshot restore --data-dir=/var/lib/etcd-restored`, `etcd` mounts the **old broken directory** (`/var/lib/etcd`) instead of the restored directory. The deleted `order-system` objects never come back!
   - **How to fix it:** Update `volumes[0].hostPath.path` to `/var/lib/etcd-restored`.

---

## Section F: CKA Exam Speed & Inspection Toolkit

On the CKA exam, `etcd` backup and restore questions are worth high points and follow a predictable pattern. Keep these exact commands handy.

### Fast `etcd` Backup, Restore & Verification Commands

| Goal | Command |
|---|---|
| Find `etcd` cert paths & data-dir | `sudo grep -E "cert|key|ca-file|data-dir|path:" /etc/kubernetes/manifests/etcd.yaml` |
| Take an `etcd` snapshot backup | `sudo ETCDCTL_API=3 etcdctl --endpoints=https://127.0.0.1:2379 --cacert=/etc/kubernetes/pki/etcd/ca.crt --cert=/etc/kubernetes/pki/etcd/server.crt --key=/etc/kubernetes/pki/etcd/server.key snapshot save /opt/etcd-backup.db` |
| Verify snapshot integrity | `sudo etcdutl --write-out=table snapshot status /opt/etcd-backup.db` |
| Restore snapshot to a new directory | `sudo etcdutl snapshot restore /opt/etcd-backup.db --data-dir=/var/lib/etcd-restored` |
| Check `etcd` container via `crictl` if API is down | `sudo crictl ps -a \| grep etcd` |
| Read `etcd` logs if `kube-apiserver` is down | `sudo crictl logs $(sudo crictl ps -a --name etcd -q \| head -n 1)` |
| Check `etcd` cluster health & member list | `sudo ETCDCTL_API=3 etcdctl --endpoints=https://127.0.0.1:2379 --cacert=/etc/kubernetes/pki/etcd/ca.crt --cert=/etc/kubernetes/pki/etcd/server.crt --key=/etc/kubernetes/pki/etcd/server.key endpoint health` |

### Fast `crictl` Recovery Check (When `kubectl` Refuses Connection)

```bash
# If you edited /etc/kubernetes/manifests/etcd.yaml and kubectl stops responding:
sudo crictl ps -a | grep -E "etcd|kube-apiserver"

# Inspect kubelet logs if the etcd Static Pod fails to start
sudo journalctl -u kubelet -n 40 --no-pager
```

---

## Section G: End-of-Day CKA Practice Exam Questions (2 Tasks)

Complete both tasks in your practice cluster before checking the solutions.

### Task 1: Take and Verify an `etcd` Snapshot Backup (Target: 5 Minutes)
- **Context:** Before a major maintenance window on `order-system`, capture a verified `etcd` backup.
- **Requirements:**
  1. Inspect `/etc/kubernetes/manifests/etcd.yaml` to confirm the exact `--cacert`, `--cert`, `--key`, and `--listen-client-urls` values.
  2. Save a snapshot of `etcd` to `/opt/order-system-snapshot.db`.
  3. Verify the snapshot status table and save the output to `/tmp/etcd-snapshot-status.txt`.

### Task 2: Disaster Recovery Restore of `order-system` (Target: 8 Minutes)
- **Context:** Simulate an accidental deletion of `order-backup-marker` in `order-system` after the snapshot was taken, then restore it.
- **Requirements:**
  0. *(Self-study simulation)* Apply `labs/day-20/working/order-system-state-marker.yaml` before Task 1's snapshot, then delete the marker (`kubectl delete configmap order-backup-marker -n order-system`) to simulate disaster.
  1. Restore `/opt/order-system-snapshot.db` into `/var/lib/etcd-restored` using `etcdutl snapshot restore`.
  2. Run `sudo grep -n "path:" /etc/kubernetes/manifests/etcd.yaml` to locate the exact `etcd-data` line, then update **only** `hostPath.path` to `/var/lib/etcd-restored` (keep `mountPath` and `--data-dir` as `/var/lib/etcd`).
  3. Wait for `etcd` and `kube-apiserver` to restart cleanly, then verify `kubectl get configmap order-backup-marker -n order-system` is restored.

---

### Solution & Verification

<div class="callout-solution">
<strong>Task 1 Solution & Verification:</strong>

```bash
# 1. Confirm cert paths and endpoint
sudo grep -E "listen-client-urls|trusted-ca-file|cert-file|key-file" \
  /etc/kubernetes/manifests/etcd.yaml

# 2. Save snapshot
sudo ETCDCTL_API=3 etcdctl \
  --endpoints=https://127.0.0.1:2379 \
  --cacert=/etc/kubernetes/pki/etcd/ca.crt \
  --cert=/etc/kubernetes/pki/etcd/server.crt \
  --key=/etc/kubernetes/pki/etcd/server.key \
  snapshot save /opt/order-system-snapshot.db

# 3. Verify snapshot status
sudo etcdutl --write-out=table snapshot status \
  /opt/order-system-snapshot.db > /tmp/etcd-snapshot-status.txt
cat /tmp/etcd-snapshot-status.txt
```
</div>

<div class="callout-solution">
<strong>Task 2 Solution & Verification:</strong>

```bash
# 0. Self-study simulation: delete the marker after taking Task 1's snapshot
kubectl delete configmap order-backup-marker -n order-system

# 1. Restore snapshot into new directory
sudo etcdutl snapshot restore /opt/order-system-snapshot.db \
  --data-dir=/var/lib/etcd-restored

# 2. Inspect exact path: lines, then update ONLY hostPath.path
sudo grep -n "path:" /etc/kubernetes/manifests/etcd.yaml
# (Keep --data-dir and volumeMounts.mountPath as /var/lib/etcd!)
sudo sed -i \
  's|^\([[:space:]]*\)path: /var/lib/etcd$|\1path: /var/lib/etcd-restored|' \
  /etc/kubernetes/manifests/etcd.yaml

# 3. Watch container restart via crictl, then verify kube-apiserver & order-system
sudo crictl ps | grep -E "etcd|kube-apiserver"
kubectl get pods -n kube-system
kubectl get configmap order-backup-marker -n order-system
```
</div>
