# Day 8: Storage Chains — PV, PVC, StorageClass, Access Modes & Reclaim Policies

**CKA Exam Domain:** Storage (10%)  
**Online Order System Focus:** How `customer-db` (D1) and `inventory-db` (D2) persist order and stock data safely inside `order-system` using `StorageClass` `fast-ssd`, `pg-data`, `inv-data`, `Retain`, and `WaitForFirstConsumer`.

---

## Section A: Before You Read — Plain-English Keywords

Before tracing how a database saves a single row to disk in Kubernetes, let us define every storage term in plain English.

| Keyword | Plain-English Meaning |
|---|---|
| **Ephemeral Storage** | Temporary disk space inside a container. When the container crashes or the Pod is deleted, every file written there disappears forever. |
| **PersistentVolume (PV)** | A cluster-wide object representing a real piece of storage (such as an AWS EBS volume, GCE Persistent Disk, or NFS share) ready for Kubernetes to use. |
| **PersistentVolumeClaim (PVC)** | A namespaced request for storage made by an app or developer. It asks for a specific size, access mode, and `StorageClass`. |
| **StorageClass (SC)** | A cluster-wide blueprint that tells Kubernetes how to automatically create a brand-new `PV` on demand using a storage plug-in. |
| **CSI (Container Storage Interface)** | The standard plug-in contract that lets Kubernetes talk to cloud or on-prem storage drivers (such as `ebs.csi.aws.com` or `pd.csi.storage.gke.io`). |
| **Dynamic Provisioning** | The automated workflow where creating a `PVC` triggers a `StorageClass` to build a matching `PV` and real cloud disk in seconds. |
| **Static Provisioning** | The manual workflow where an administrator creates a `PV` first, and a `PVC` later binds to that pre-existing `PV`. |
| **Access Modes** | Rules defining how many Worker Nodes can mount a volume at once and whether they can write (`RWO`, `ROX`, `RWX`, `RWOP`). |
| **Reclaim Policy** | What Kubernetes does to the underlying `PV` and physical disk after someone deletes the `PVC` (`Retain` keeps data; `Delete` destroys it). |
| **Volume Binding Mode** | Controls *when* a `PVC` is bound to a `PV` (`Immediate` binds right away; `WaitForFirstConsumer` waits until a Pod is scheduled to a node). |
| **volumeClaimTemplates** | A `StatefulSet` feature that automatically stamps out a unique, dedicated `PVC` for every Pod replica (for example, `pg-data-customer-db-0`). |
| **Volume Expansion** | Increasing the disk size of an existing `PVC` without deleting the database, enabled by `allowVolumeExpansion: true` on the `StorageClass`. |

---

## Section B: The Big Picture & Everyday Analogy

By default, containers are forgetful. If you run Postgres inside a Pod without external storage and that Pod restarts on another Worker Node, every customer account and order record vanishes.

To protect `customer-db` and `inventory-db` in our **Online Order System**, Kubernetes separates **compute** (the Pod) from **storage** (the disk) using a four-link chain. Think of it like **renting a secure storage locker at a self-storage facility**:

1. **The `StorageClass` (`fast-ssd`) is the Facility Catalog.** It describes the tier of locker available ("Climate-controlled SSD locker, billed per GB, never shred contents on checkout").
2. **The `PersistentVolumeClaim` (`pg-data`) is your Rental Voucher.** Your database Pod hands in a voucher saying: *"I need 20Gi of `fast-ssd` space that only one server writes to at a time."*
3. **The `PersistentVolume` is the Physical Locker.** The facility manager (CSI driver) builds or assigns a real 20Gi SSD locker and stamps your voucher as `Bound`.
4. **The `volumeMount` is the Keycard inside your Pod.** It opens that locker at `/var/lib/postgresql/data` inside the Postgres container so every `INSERT` lands on durable disk.

Now add two critical real-world rules from our facility analogy:

- **`WaitForFirstConsumer`:** Suppose the storage company has warehouses in Building A (Zone A) and Building B (Zone B). If they build your locker *before* knowing which building your worker lives in, your worker might be assigned to Building B while your locker is stuck in Building A. `WaitForFirstConsumer` waits until the scheduler picks the worker's building first, then builds the locker right next door.
- **`Retain` Reclaim Policy:** If an engineer accidentally deletes the rental voucher (`kubectl delete pvc pg-data`), `Delete` shreds the locker and all customer orders immediately. `Retain` locks the door and keeps every byte safe until a human reviews it.

---

## Section C: Deep-Dive Textbook Walkthrough

Let us trace the complete storage lifecycle for `customer-db` (D1) and `inventory-db` (D2) in the `order-system` namespace.

### 1. Volume Types: `emptyDir`, `hostPath`, and `persistentVolumeClaim`
Before configuring a `PV` and `PVC`, know the three core Kubernetes volume types and why databases require persistent claims:
- **`emptyDir`:** Created empty when a Pod lands on a Worker Node and deleted the instant the Pod is removed. Useful for temporary scratch space or sharing files between containers in the same Pod—fatal for `customer-db`.
- **`hostPath`:** Mounts a file or directory directly from the Worker Node's local filesystem (such as `/var/log` on a node). If that node dies or the Pod reschedules elsewhere, the Pod starts with empty data, and `hostPath` creates serious security risks.
- **`persistentVolumeClaim`:** Mounts a decoupled, network-attached or CSI-managed persistent disk backed by a `PV` and `PVC`. If `customer-db` reschedules to another node, Kubernetes detaches the disk from the old node and attaches it to the new node with all rows intact.

### 2. The 4-Link Storage Chain
When `customer-db` starts, Kubernetes connects four objects in order:

```text
StorageClass (fast-ssd)
   │  provisions disk via CSI when claimed
   ▼
PersistentVolumeClaim (pg-data-customer-db-0)
   └──[1:1 Bound]──▶ PersistentVolume (pvc-9a8f...)
   │
   ▼  referenced in Pod spec.volumes / volumeClaimTemplates
Container volumeMounts (mountPath: /var/lib/postgresql/data)
```

Notice two crucial scopes:
- **`StorageClass` and `PersistentVolume` are cluster-scoped.** They do **not** have a `namespace` field. Any namespace can request storage from `fast-ssd`.
- **`PersistentVolumeClaim` and `Pod` are namespace-scoped.** Both live inside `order-system`. A Pod in `order-system` cannot mount a `PVC` from `default`.

### 3. Static vs. Dynamic Provisioning
In **Static Provisioning**, a cluster admin pre-creates a `PV` pointing to an existing NFS server or disk ID. When a `PVC` arrives asking for `10Gi` and matching `accessModes`, Kubernetes binds it to an available `PV` of at least `10Gi` (if one exists) and marks both `Bound`.

In **Dynamic Provisioning**, no `PV` exists beforehand. The `PVC` names `storageClassName: fast-ssd`. The CSI controller sees that `fast-ssd` uses a dynamic provisioner, provisions a fresh SSD volume in the cloud, auto-generates a `PV` object, and binds the `PVC` to it.

If `storageClassName` is omitted on a `PVC`, Kubernetes uses the cluster's **default** `StorageClass` (marked with annotation `storageclass.kubernetes.io/is-default-class: "true"`). If you explicitly set `storageClassName: ""` (empty string), dynamic provisioning is disabled and Kubernetes looks only for a pre-created static `PV`.

### 4. Access Modes Explained
Every `PV` and `PVC` declares `accessModes`, which tell Kubernetes how Worker Nodes may mount the volume:

| Access Mode | Short Code | Meaning & Typical Storage |
|---|---|---|
| `ReadWriteOnce` | `RWO` | Mounted read-write by **a single node** at a time. Standard for block storage (`fast-ssd`, EBS, GCE PD) and databases like `customer-db`. |
| `ReadOnlyMany` | `ROX` | Mounted read-only by **many nodes** simultaneously. Useful for shared static datasets or ML model weights. |
| `ReadWriteMany` | `RWX` | Mounted read-write by **many nodes** at once. Requires network file systems (NFS, EFS, CephFS); standard cloud block disks reject `RWX`. |
| `ReadWriteOncePod` | `RWOP` | Mounted read-write by **a single Pod** on a single node (stronger isolation than `RWO` when two Pods share one node). |

A common trap: **a `PVC` will stay `Pending` forever** if you request `ReadWriteMany` from a block-only `StorageClass` like `fast-ssd`.

### 5. Reclaim Policies: `Retain` vs. `Delete`
Once a `PVC` is deleted, Kubernetes checks the `PV`'s `persistentVolumeReclaimPolicy`:
- **`Delete`:** Automatically deletes both the `PV` object and the underlying cloud disk. This is the default for many cloud `StorageClass` definitions, and it is dangerous for databases.
- **`Retain`:** Keeps the `PV` object and the physical disk intact. The `PV` transitions to status **`Released`**. A new `PVC` cannot immediately bind to a `Released` `PV` because the `PV` still holds a `spec.claimRef` pointing to the deleted `PVC`.

To **recover and reuse a `Released` `PV`** on the CKA exam or in production:
1. Confirm the old `PVC` is deleted and inspect `kubectl get pv <pv-name>` (status shows `Released`).
2. Remove `spec.claimRef` from the `PV` (using `kubectl edit pv <pv-name>` or `kubectl patch`):
   ```bash
   kubectl patch pv <pv-name> --type=json \
     -p='[{"op":"remove","path":"/spec/claimRef"}]'
   ```
3. Verify `kubectl get pv <pv-name>` transitions from `Released` back to **`Available`**. A new matching `PVC` can now bind to it with all existing data preserved.

For our **Online Order System**, `fast-ssd` sets **`reclaimPolicy: Retain`** so neither `customer-db` (`pg-data`) nor `inventory-db` (`inv-data`) can lose data from an accidental `kubectl delete pvc`.

### 6. `Immediate` vs. `WaitForFirstConsumer`
Cloud clusters usually span multiple Availability Zones (for example, `us-east-1a`, `us-east-1b`, `us-east-1c`), and block disks belong to a single zone:
- **`Immediate` (legacy default):** As soon as you apply the `PVC`, Kubernetes creates the disk in a random zone (say `us-east-1a`). Later, `kube-scheduler` might want to place `customer-db-0` on a node in `us-east-1b` (because `1a` is full or has a taint). The Pod fails with `volume node affinity conflict`.
- **`WaitForFirstConsumer`:** The `PVC` stays `Pending` intentionally until a Pod using that `PVC` is ready to be scheduled. `kube-scheduler` considers CPU, RAM, taints, and affinity first, picks a node in `us-east-1b`, and *then* tells the CSI driver to create the disk in `us-east-1b`.

### 7. StatefulSet `volumeClaimTemplates` and Volume Expansion
Unlike a `Deployment` (where all replicas share the same Pod template and would fight over one `RWO` `PVC`), a `StatefulSet` gives each replica its own stable identity and its own `PVC` via `volumeClaimTemplates`:
- `customer-db-0` gets `pg-data-customer-db-0`.
- `inventory-db-0` gets `inv-data-inventory-db-0`.

When traffic grows and `pg-data-customer-db-0` fills up, `allowVolumeExpansion: true` on `fast-ssd` lets you grow `spec.resources.requests.storage` from `20Gi` to `40Gi` directly on the `PVC` without deleting the database.

Two rules to remember for the CKA exam:
- <mark class="attn-highlight">You can only expand, never shrink a PVC</mark> (lowering the size is rejected by the API Server).
- Live expansion requires a CSI driver that supports resizing (such as `ebs.csi.aws.com` or `pd.csi.storage.gke.io`); local lab provisioners like `rancher.io/local-path` do **not** support live PVC expansion. If a CSI driver reports `FileSystemResizePending`, restarting the Pod completes the filesystem resize on mount.
- **Postgres `PGDATA` subdirectory note:** When mounting a freshly formatted block volume (`ext4`), the filesystem root contains a `lost+found` directory. Postgres refuses to initialize directly in a non-empty root, so production StatefulSets set `PGDATA=/var/lib/postgresql/data/pgdata` (or `volumeMounts[].subPath: pgdata`).

<div class="callout-interview">
<strong>Hire-Ready Interview Signal:</strong> If an interviewer asks <em>"Why did a StatefulSet Pod get stuck in Pending with <code>0/3 nodes are available: 1 node(s) had volume node affinity conflict</code>?"</em>, explain that the <code>StorageClass</code> used <mark class="attn-highlight">volumeBindingMode: WaitForFirstConsumer</mark> vs. <code>Immediate</code>: <code>Immediate</code> created the disk in a different Availability Zone from the available Worker Node.

Switching the <code>StorageClass</code> to <code>WaitForFirstConsumer</code> lets the scheduler choose the node first before provisioning the disk. Also mention that setting <code>reclaimPolicy: Retain</code> prevents accidental <code>kubectl delete pvc</code> commands from wiping production databases.
</div>

---

## Section D: Multi-File Code Walkthrough & Connection Map

Let us inspect the split manifests for our storage tier inside `labs/day-08/working/`. Every line stays within 84 characters for clean reading.

### File 1: `00-namespace.yaml`
```yaml
apiVersion: v1
kind: Namespace
metadata:
  name: order-system          # Isolates all Online Order System workloads
  labels:
    project: online-orders
```

### File 2: `01-storageclass-fast-ssd.yaml`
```yaml
apiVersion: storage.k8s.io/v1
kind: StorageClass            # Cluster-scoped (no metadata.namespace!)
metadata:
  name: fast-ssd              # [LINK A] Referenced by PVC storageClassName
provisioner: ebs.csi.aws.com  # CSI driver (swap for local-path/pd.csi in labs)
parameters:
  type: gp3                   # High-IOPS SSD tier for order databases
  encrypted: "true"           # Encrypt customer & inventory data at rest
reclaimPolicy: Retain         # Never auto-delete disk if PVC is deleted
volumeBindingMode: WaitForFirstConsumer  # Bind in the Pod's chosen zone
allowVolumeExpansion: true    # Allow resizing PVC without downtime
```

### File 3: `02-customer-db-statefulset.yaml`
```yaml
apiVersion: v1
kind: Service
metadata:
  name: customer-db-headless  # [LINK B] Headless DNS for StatefulSet Pods
  namespace: order-system
spec:
  clusterIP: None             # Headless: returns Pod IPs directly
  selector:
    app: customer-db
  ports:
    - name: postgres
      port: 5432
      targetPort: 5432
---
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: customer-db           # D1: Stores customer accounts & orders
  namespace: order-system
spec:
  serviceName: customer-db-headless  # [LINK B] Matches headless Service
  replicas: 1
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
          ports:
            - containerPort: 5432
          env:
            - name: POSTGRES_DB
              value: customers
            - name: POSTGRES_USER
              value: orderadmin
            - name: POSTGRES_PASSWORD
              value: "demo-pass-only"
          volumeMounts:
            - name: pg-data   # [LINK C] Matches volumeClaimTemplates.name
              mountPath: /var/lib/postgresql/data
          resources:
            requests:
              cpu: "250m"
              memory: "256Mi"
            limits:
              cpu: "500m"
              memory: "512Mi"
  volumeClaimTemplates:
    - metadata:
        name: pg-data         # [LINK C] Stamps out pg-data-customer-db-0
      spec:
        accessModes: ["ReadWriteOnce"]
        storageClassName: fast-ssd   # [LINK A] Matches StorageClass name
        resources:
          requests:
            storage: 20Gi
```

### File 4: `03-inventory-db-statefulset.yaml`
```yaml
apiVersion: v1
kind: Service
metadata:
  name: inventory-db-headless # [LINK B2] Headless DNS for inventory-db
  namespace: order-system
spec:
  clusterIP: None
  selector:
    app: inventory-db
  ports:
    - name: postgres
      port: 5432
      targetPort: 5432
---
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: inventory-db          # D2: Stores product stock counts
  namespace: order-system
spec:
  serviceName: inventory-db-headless  # [LINK B2] Matches headless Service
  replicas: 1
  selector:
    matchLabels:
      app: inventory-db
  template:
    metadata:
      labels:
        app: inventory-db
    spec:
      containers:
        - name: postgres
          image: postgres:16-alpine
          ports:
            - containerPort: 5432
          env:
            - name: POSTGRES_DB
              value: inventory
            - name: POSTGRES_USER
              value: orderadmin
            - name: POSTGRES_PASSWORD
              value: "demo-pass-only"
          volumeMounts:
            - name: inv-data  # [LINK D] Matches volumeClaimTemplates.name
              mountPath: /var/lib/postgresql/data
          resources:
            requests:
              cpu: "250m"
              memory: "256Mi"
            limits:
              cpu: "500m"
              memory: "512Mi"
  volumeClaimTemplates:
    - metadata:
        name: inv-data        # [LINK D] Stamps out inv-data-inventory-db-0
      spec:
        accessModes: ["ReadWriteOnce"]
        storageClassName: fast-ssd   # [LINK A] Matches StorageClass name
        resources:
          requests:
            storage: 10Gi
```

### The 4 File-Connection Chains Map

Trace how every link locks together across the four files using our 4 File-Connection Chains:

```text
[1] Traffic (StatefulSet -> Headless Service):
  [StatefulSet.spec]                  [Headless Service]
    serviceName: customer-db-headless  <==[B]==  name: customer-db-headless
    serviceName: inventory-db-headless <==[B2]== name: inventory-db-headless

[2] Config/Secret (DB Environment):
  [containers[0].env] -> POSTGRES_DB, POSTGRES_USER, POSTGRES_PASSWORD
  (In production, inject credentials via Secret cc-api-creds / DB Secret)

[3] Storage (StorageClass -> PVC Template -> Container Mount):
  [01-storageclass-fast-ssd.yaml]     [02-customer-db / 03-inventory-db]
    metadata.name: fast-ssd   <==[A]== volumeClaimTemplates.spec.storageClassName
  [volumeClaimTemplates]              [containers[0].volumeMounts]
    metadata.name: pg-data    <==[C]== name: pg-data  -> /var/lib/postgresql/data
    metadata.name: inv-data   <==[D]== name: inv-data -> /var/lib/postgresql/data

[4] Identity (Namespace Isolation):
  [00-namespace.yaml]                 [All DB Services & StatefulSets]
    metadata.name: order-system <====> metadata.namespace: order-system
  (Note: StorageClass & PV have NO namespace — they are cluster-scoped!)
```

---

## Section E: "Review the AI's Code" Audit Challenge

An AI assistant generated `labs/day-08/ai-audit-broken/storage-ai-pr.yaml` to provision `fast-ssd` and `customer-db` in `order-system`. **Inspect every line carefully and find 3 subtle production bugs before reading the Answer Key.**

```yaml
apiVersion: storage.k8s.io/v1
kind: StorageClass
metadata:
  name: fast-ssd
provisioner: ebs.csi.aws.com
reclaimPolicy: Delete
volumeBindingMode: Immediate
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
      containers:
        - name: postgres
          image: postgres:16-alpine
          ports:
            - containerPort: 5432
          volumeMounts:
            - name: pg-storage
              mountPath: /var/lib/postgresql/data
  volumeClaimTemplates:
    - metadata:
        name: pg-data
      spec:
        accessModes: ["ReadWriteMany"]
        storageClassName: fast_ssd
        resources:
          requests:
            storage: 20Gi
```

### Audit Answer Key (3 Production Bugs Caught)

1. **Bug 1 — Dangerous StorageClass Policy (`Delete` + `Immediate`):**
   - **Where:** `StorageClass` `fast-ssd` sets `reclaimPolicy: Delete` and `volumeBindingMode: Immediate`.
   - **Why it breaks production:** Any accidental `kubectl delete pvc` permanently destroys the underlying customer database disk. Worse, `Immediate` can provision the disk in a zone where no Worker Node has free capacity, leaving `customer-db-0` stuck in `Pending` with a volume node affinity conflict.
   - **How to catch it fast:** Run `kubectl get sc fast-ssd` and verify the `RECLAIMPOLICY` (`Retain`) and `VOLUMEBINDINGMODE` (`WaitForFirstConsumer`) columns before deploying any database.

2. **Bug 2 — Broken `StorageClass` Name + Invalid `AccessMode` on Block CSI:**
   - **Where:** `volumeClaimTemplates.spec` specifies `storageClassName: fast_ssd` (underscore instead of hyphen) and `accessModes: ["ReadWriteMany"]`.
   - **Why it breaks production:** First, `fast_ssd` does not exist, so the `PVC` stays `Pending` forever waiting for a non-existent `StorageClass`. Second, even after fixing the name to `fast-ssd`, `ebs.csi.aws.com` is a block storage driver that only supports `ReadWriteOnce`, not `ReadWriteMany`.
   - **How to catch it fast:** Run `kubectl describe pvc pg-data-customer-db-0 -n order-system` and check the `Events` section for `storageclass.storage.k8s.io "fast_ssd" not found` or `InvalidAccessMode`.

3. **Bug 3 — Broken Volume Mount Name (`pg-storage` vs. `pg-data`):**
   - **Where:** `containers[0].volumeMounts[0].name` is `pg-storage`, while `volumeClaimTemplates[0].metadata.name` is `pg-data`.
   - **Why it breaks production:** The Kubernetes API Server rejects Pod creation inside the StatefulSet because `pg-storage` is not defined in `volumes` or `volumeClaimTemplates`. Even if `pg-storage` existed elsewhere, Postgres would not mount the persistent disk.
   - **How to catch it fast:** Run `kubectl describe statefulset customer-db -n order-system` and check `Events` for `FailedCreate` / `Not found: volumeMounts[0].name: "pg-storage"`.

---

## Section F: CKA Exam Speed & Inspection Toolkit

Storage tasks on the CKA exam are worth 10% and are usually fast points if you know which columns and events to inspect immediately.

### Fast Storage Inspection Commands

| Goal | Command |
|---|---|
| List all StorageClasses, provisioners & reclaim policies | `kubectl get sc` |
| List all PVs (cluster-wide) with capacity & status | `kubectl get pv` |
| List PVCs in `order-system` and check `Bound` status | `kubectl get pvc -n order-system` |
| Diagnose why a PVC is stuck in `Pending` | `kubectl describe pvc <pvc-name> -n order-system` |
| Check which PV a PVC bound to and its reclaim policy | `kubectl get pv <pv-name> -o yaml` |
| Resize an existing PVC (when `allowVolumeExpansion: true`) | `kubectl patch pvc <pvc> -n order-system -p '{"spec":{"resources":{"requests":{"storage":"30Gi"}}}}'` |
| Change a PV's reclaim policy from `Delete` to `Retain` | `kubectl patch pv <pv-name> -p '{"spec":{"persistentVolumeReclaimPolicy":"Retain"}}'` |
| Recover a `Released` PV back to `Available` | `kubectl patch pv <pv-name> --type=json -p='[{"op":"remove","path":"/spec/claimRef"}]'` |
| Inspect mounted paths inside a running Pod | `kubectl describe pod <pod> -n order-system \| grep -A 5 Mounts` |

### CKA Exam Tips for Storage
- **Always check `kubectl get sc` first:** The exam cluster often already has a `StorageClass` named `local-path`, `standard`, or `csi-hostpath-sc`. Never guess the provisioner name when creating a new `StorageClass`—inspect the existing one with `kubectl get sc -o yaml`.
- **Remember immutability:** You cannot edit `spec.accessModes` or `spec.storageClassName` on an existing `PVC`. If you made a typo on a brand-new `PVC`, delete and recreate it.
- **Static PV binding checklist:** For a `PVC` to bind to a static `PV`, four things must align: `storageClassName` (must match, or both `""`), `accessModes` (must match), `capacity` (`PV` >= `PVC`), and optional `selector` labels.

---

## Section G: End-of-Day CKA Practice Exam Questions (2 Tasks)

Complete both tasks in the `order-system` namespace on your practice cluster before checking the solutions.

### Task 1: Create a Safe `StorageClass` and Static/Dynamic `PVC` Chain (Target: 7 Minutes)
- **Namespace:** `order-system` (create if missing).
- **Requirements:**
  1. Create a `StorageClass` named `fast-ssd` using your cluster's existing CSI or `local-path` provisioner (check `kubectl get sc`), with `reclaimPolicy: Retain`, `volumeBindingMode: WaitForFirstConsumer`, and `allowVolumeExpansion: true`.
  2. Create a `PersistentVolumeClaim` named `pg-data` in `order-system` requesting `2Gi` with `ReadWriteOnce` access mode and `storageClassName: fast-ssd`.
  3. Verify `pg-data` status is `Pending` (because of `WaitForFirstConsumer`), then launch a Pod named `db-tester` in `order-system` using image `busybox:1.36` (`sleep 3600`) that mounts `pg-data` at `/var/lib/postgresql/data`.
  4. Verify `pg-data` transitions to `Bound` and `db-tester` is `Running`.

### Task 2: Protect Data with `Retain` & Resize a `PVC` (Target: 7 Minutes)
- **Namespace:** `order-system`.
- **Requirements:**
  1. Create a `PersistentVolume` named `inv-backup-pv` with `5Gi` capacity, `ReadWriteOnce` access mode, `persistentVolumeReclaimPolicy: Retain`, `storageClassName: manual`, and `hostPath.path: /mnt/inv-backup`.
  2. Create a `PersistentVolumeClaim` named `inv-backup-pvc` in `order-system` requesting `3Gi`, `ReadWriteOnce`, and `storageClassName: manual`. Confirm it binds to `inv-backup-pv`.
  3. Expand the `pg-data` `PVC` from Task 1 from `2Gi` to `4Gi` (note: `rancher.io/local-path` does not support live PVC expansion, so this requires a CSI driver like `ebs.csi.aws.com` or `pd.csi.storage.gke.io`) and save `kubectl get pv,pvc -n order-system` to `/tmp/day08-storage.txt`.

---

### Solution & Verification

<div class="callout-solution">
<strong>Task 1 Solution & Verification:</strong>

```bash
kubectl create ns order-system --dry-run=client -o yaml | kubectl apply -f -

# 1. Inspect your cluster's existing provisioner first
# (e.g., rancher.io/local-path or k8s.io/minikube-hostpath)
kubectl get sc

# 2. Apply StorageClass fast-ssd (replace provisioner with your cluster's provisioner)
cat <<'EOF' | kubectl apply -f -
apiVersion: storage.k8s.io/v1
kind: StorageClass
metadata:
  name: fast-ssd
provisioner: rancher.io/local-path
reclaimPolicy: Retain
volumeBindingMode: WaitForFirstConsumer
allowVolumeExpansion: true
EOF

# 3. Create PVC pg-data (stays Pending due to WaitForFirstConsumer)
cat <<'EOF' | kubectl apply -f -
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: pg-data
  namespace: order-system
spec:
  accessModes: ["ReadWriteOnce"]
  storageClassName: fast-ssd
  resources:
    requests:
      storage: 2Gi
EOF
kubectl get pvc pg-data -n order-system

# 4. Launch db-tester Pod to trigger binding
cat <<'EOF' | kubectl apply -f -
apiVersion: v1
kind: Pod
metadata:
  name: db-tester
  namespace: order-system
spec:
  containers:
    - name: tester
      image: busybox:1.36
      command: ["sh", "-c", "sleep 3600"]
      volumeMounts:
        - name: pg-data
          mountPath: /var/lib/postgresql/data
  volumes:
    - name: pg-data
      persistentVolumeClaim:
        claimName: pg-data
EOF

kubectl wait --for=condition=Ready pod/db-tester -n order-system --timeout=60s
kubectl get pvc pg-data -n order-system
# Expected: STATUS = Bound
```
</div>

<div class="callout-solution">
<strong>Task 2 Solution & Verification:</strong>

```bash
# 1. Create static PV inv-backup-pv
cat <<'EOF' | kubectl apply -f -
apiVersion: v1
kind: PersistentVolume
metadata:
  name: inv-backup-pv
spec:
  capacity:
    storage: 5Gi
  accessModes: ["ReadWriteOnce"]
  persistentVolumeReclaimPolicy: Retain
  storageClassName: manual
  hostPath:
    path: /mnt/inv-backup
EOF

# 2. Create matching PVC inv-backup-pvc
cat <<'EOF' | kubectl apply -f -
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: inv-backup-pvc
  namespace: order-system
spec:
  accessModes: ["ReadWriteOnce"]
  storageClassName: manual
  resources:
    requests:
      storage: 3Gi
EOF

kubectl get pvc inv-backup-pvc -n order-system
# Expected: STATUS = Bound, VOLUME = inv-backup-pv

# 3. Expand pg-data PVC from 2Gi to 4Gi (requires CSI driver e.g. ebs.csi.aws.com;
#    rancher.io/local-path does not support live expansion) and record state
kubectl patch pvc pg-data -n order-system \
  -p '{"spec":{"resources":{"requests":{"storage":"4Gi"}}}}'
kubectl get pv,pvc -n order-system > /tmp/day08-storage.txt
cat /tmp/day08-storage.txt
```
</div>
