# Day 5: StatefulSets, DaemonSets, Jobs & CronJobs

**CKA Exam Domain:** Workloads & Scheduling (15%) & Storage (10%)  
**Online Order System Focus:** Building `customer-db` (D1), `inventory-db` (D2), and the `nightly-stock-audit` CronJob inside `order-system`.

---

## Section A: Before You Read — Plain-English Keywords

Before we launch databases and scheduled tasks, let us define every new Kubernetes workload term in plain English.

| Keyword | Plain-English Meaning |
|---|---|
| **StatefulSet** | A workload controller for apps that need **stable names** (`customer-db-0`, `customer-db-1`), **ordered startup**, and **dedicated persistent disks** that stay attached even if a Pod moves. |
| **Headless Service** | A Service with `clusterIP: None`. Instead of giving you one shared virtual IP, DNS returns the direct Pod IP of each StatefulSet Pod (`customer-db-0.customer-db-headless`). |
| **Ordinal Index** | The sequential number (`-0`, `-1`, `-2`) attached to every StatefulSet Pod name and its personal PVC (`pg-data-customer-db-0`). |
| **volumeClaimTemplates** | A blueprint inside a StatefulSet that automatically creates a separate, dedicated PVC disk for each Pod copy. |
| **StorageClass (`fast-ssd`)** | A cluster-wide disk profile telling the CSI plugin how to provision a real volume when a PVC asks for `storageClassName: fast-ssd`. |
| **DaemonSet** | A controller that runs **exactly one Pod copy on every Worker Node** (such as a node log collector or monitoring agent). |
| **Job** | A controller that runs one or more Pods to **completion** (exit code `0`) for a one-off task, then stops instead of restarting forever. |
| **CronJob** | A scheduler that creates a **Job** automatically on a recurring Linux cron schedule (for example, `0 2 * * *` at 2:00 AM daily). |
| **concurrencyPolicy** | Tells a CronJob what to do if the previous run is still going when the next schedule arrives: `Allow`, `Forbid` (skip), or `Replace`. |

---

## Section B: The Big Picture & Everyday Analogy

So far in Week 1, `ecommerce`, `cybercheck`, and `shipping` have all used **Deployments**. Deployments treat Pods like **identical rental scooters**: if scooter #42 breaks, you throw it away and grab any new scooter with a random name like `ecommerce-7d9f8b-x9k2p`.

Databases and batch tasks cannot work like rental scooters. You cannot throw away `customer-db` and replace it with an empty disk, and you do not want a nightly inventory audit to restart forever after it finishes!

Picture **a commercial warehouse with four different types of workers**:

1. **StatefulSets (`customer-db` & `inventory-db`) are Assigned Desk Accountants.** Accountant `0` (`customer-db-0`) always sits at Desk `0` with Locked Filing Cabinet `0` (`pg-data-customer-db-0`). If Accountant `0` goes home sick and a replacement arrives, the replacement takes **Desk 0** and unlocks **Cabinet 0**—never someone else's cabinet.
2. **A Headless Service (`customer-db-headless`) is the Direct Extension Directory.** Instead of a receptionists's round-robin queue (`ClusterIP`), calling `customer-db-0.customer-db-headless.order-system.svc.cluster.local` rings Accountant `0` directly.
3. **DaemonSets are Security Guards at Every Building Entrance.** Every Worker Node is a building entrance. When a new Worker Node joins the cluster, the DaemonSet automatically places one guard Pod on it—no `replicas` number needed.
4. **Jobs & CronJobs (`nightly-stock-audit`) are Nightly Stock Auditors.** A **Job** is a one-time audit crew: they count every box, write the report, and go home (`Completed`). A **CronJob** is the calendar alarm that calls that audit crew at 2:00 AM every night.

---

## Section C: Deep-Dive Textbook Walkthrough

Let us look closely at how each of these four controllers works under the hood and why `customer-db`, `inventory-db`, and `nightly-stock-audit` depend on them.

### 1. StatefulSets + Headless Services (`customer-db` & `inventory-db`)
A Deployment cannot give two database replicas separate disks—if you attach one PVC to a Deployment with `replicas: 2`, both Pods fight over the same volume! A **StatefulSet** solves this with three guarantees:

1. **Predictable DNS Names:** Every Pod gets a fixed name (`<sts-name>-<ordinal>`), such as `customer-db-0` and `customer-db-1`. When paired with a **Headless Service** (`clusterIP: None`) whose `metadata.name` matches `StatefulSet.spec.serviceName`, CoreDNS creates an `A` record for each Pod:
   - `customer-db-0.customer-db-headless.order-system.svc.cluster.local`
2. **Ordered Creation & Termination:** By default (`podManagementPolicy: OrderedReady`), Kubernetes starts `customer-db-0` and waits until it is `Ready` before starting `customer-db-1`. When scaling down, it deletes in reverse order (`-1` before `-0`).
3. **Sticky Storage (`volumeClaimTemplates`):** Each Pod gets its own PVC named `<template-name>-<pod-name>`, such as `pg-data-customer-db-0` and `inv-data-inventory-db-0`. If you delete Pod `customer-db-0`, Kubernetes recreates `customer-db-0` and re-attaches `pg-data-customer-db-0` so zero customer orders are lost.

> **Production `PGDATA` Warning:** On real `ext4` PVCs, the root mount `/var/lib/postgresql/data` contains a `lost+found` directory, which causes PostgreSQL `initdb` to fail unless you set `PGDATA: /var/lib/postgresql/data/pgdata` (a subdirectory) in your Pod env.

### 2. DaemonSets: One Pod per Node
A **DaemonSet** looks almost identical to a Deployment YAML, except it has **no `spec.replicas` field**. Instead, the DaemonSet Controller watches the node list:
- Whenever a new Worker Node joins the cluster, it schedules one Pod onto that node.
- By default, DaemonSets skip Control Plane nodes that carry the `node-role.kubernetes.io/control-plane:NoSchedule` taint unless you add matching `tolerations`.
- Classic examples in production: `kube-proxy`, CNI plugins (Calico/Cilium), and log shippers like Fluent Bit.

### 3. Jobs: Run-to-Completion Tasks
A **Job** creates one or more Pods and tracks how many succeed (`exit 0`):
- **`completions`:** How many total successful Pod runs are needed (default `1`).
- **`parallelism`:** How many Pods can run at the same time (default `1`).
- **`backoffLimit`:** How many retries Kubernetes attempts before marking the Job `Failed` (default `6`).
- **`activeDeadlineSeconds`:** Maximum runtime in seconds before Kubernetes kills a hung Job.
- **`ttlSecondsAfterFinished`:** Automatically deletes a finished Job (and its completed/failed Pods) N seconds after completion (for example, `3600` seconds = 1 hour) so old Pods do not bloat `etcd`.
- **Crucial rule:** <mark class="attn-highlight">A Job's `template.spec.restartPolicy` cannot be `Always`</mark> (the Deployment default). It must be `OnFailure` (restart container in the same Pod) or `Never` (create a new Pod on failure).

```yaml
apiVersion: batch/v1
kind: Job
metadata:
  name: order-backfill
  namespace: order-system
spec:
  completions: 4              # Need 4 successful Pod runs total
  parallelism: 2              # Run 2 Pods at a time
  backoffLimit: 3             # Fail the Job after 3 retries
  ttlSecondsAfterFinished: 300  # Auto-clean Job + Pods 5m after finish
  template:
    spec:
      restartPolicy: Never
      containers:
        - name: worker
          image: busybox:1.36
          command: ["sh", "-c", "echo 'Processed batch'; sleep 2"]
```

### 4. CronJobs: Scheduled Jobs (`nightly-stock-audit`)
A **CronJob** wraps a `jobTemplate` inside a standard 5-field cron `schedule` (`minute hour day-of-month month day-of-week`):
- `"0 2 * * *"` runs `nightly-stock-audit` every day at 02:00 UTC.
- Always set **`concurrencyPolicy: Forbid`** for database audits so two audits never overlap if one runs slow.
- Set `successfulJobsHistoryLimit: 3` and `failedJobsHistoryLimit: 1` so old completed Pods do not clutter `kubectl get pods`.

<div class="callout-interview">
<strong>Hire-Ready Interview Signal:</strong> If an interviewer asks <em>"Why does a StatefulSet require a Headless Service (<code>clusterIP: None</code>)?"</em>, answer: <em>"A normal ClusterIP load-balances across all Pods, which breaks primary-replica database routing. Setting <code>clusterIP: None</code> tells CoreDNS to return individual Pod A-records like <code>customer-db-0.customer-db-headless</code> so apps and replicas can reach exact database instances by name."</em>
</div>

---

## Section D: Multi-File Code Walkthrough & Connection Map

Let us inspect the canonical manifests for `customer-db` (D1), `inventory-db` (D2), and `nightly-stock-audit` inside `labs/day-05/working/`. (In local clusters like `kind` or `minikube`, note that a `StorageClass` named `fast-ssd` must exist or map to your cluster's provisioner.)

### File 1: `00-fast-ssd-sc.yaml`
```yaml
apiVersion: storage.k8s.io/v1
kind: StorageClass
metadata:
  name: fast-ssd              # [CHAIN 3] Referenced by volumeClaimTemplates
provisioner: kubernetes.io/no-provisioner  # Swap for ebs.csi / hostpath in lab
volumeBindingMode: WaitForFirstConsumer
```

### File 2: `01-customer-db-auth.yaml`
```yaml
apiVersion: v1
kind: Secret
metadata:
  name: customer-db-auth      # [CHAIN 2] Referenced by customer-db STS
  namespace: order-system
  labels:
    app: customer-db
type: Opaque
stringData:
  POSTGRES_USER: order_admin
  POSTGRES_PASSWORD: change_me_dev_123
  POSTGRES_DB: customers
```

### File 3: `02-customer-db-headless.yaml`
```yaml
apiVersion: v1
kind: Service
metadata:
  name: customer-db-headless  # [CHAIN 1] Must match STS spec.serviceName!
  namespace: order-system
  labels:
    app: customer-db
spec:
  clusterIP: None             # Headless! Returns direct Pod DNS records
  selector:
    app: customer-db          # [CHAIN 1] Matches customer-db Pod labels
  ports:
    - name: postgres
      port: 5432
      targetPort: 5432
```

### File 4: `03-customer-db-sts.yaml`
```yaml
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: customer-db
  namespace: order-system
  labels:
    app: customer-db
spec:
  serviceName: customer-db-headless  # [CHAIN 1] Links to Headless Service
  replicas: 1
  selector:
    matchLabels:
      app: customer-db        # [CHAIN 4] Matches template.metadata.labels
  template:
    metadata:
      labels:
        app: customer-db      # [CHAIN 1 & 4]
    spec:
      containers:
        - name: postgres
          image: postgres:16-alpine
          ports:
            - name: postgres
              containerPort: 5432
          envFrom:
            - secretRef:
                name: customer-db-auth  # [CHAIN 2] Injects DB credentials
          volumeMounts:
            - name: pg-data             # [CHAIN 3] Matches volumeClaimTemplates
              mountPath: /var/lib/postgresql/data
          resources:
            requests:
              cpu: "100m"
              memory: "256Mi"
            limits:
              cpu: "500m"
              memory: "512Mi"
  volumeClaimTemplates:
    - metadata:
        name: pg-data                   # [CHAIN 3] Creates pg-data-customer-db-0
      spec:
        accessModes: ["ReadWriteOnce"]
        storageClassName: fast-ssd      # [CHAIN 3] Matches 00-fast-ssd-sc.yaml
        resources:
          requests:
            storage: 5Gi
```

### File 5: `04-inventory-db-auth.yaml`
```yaml
apiVersion: v1
kind: Secret
metadata:
  name: inventory-db-auth     # [CHAIN 2] Referenced by inventory-db STS
  namespace: order-system
  labels:
    app: inventory-db
type: Opaque
stringData:
  POSTGRES_USER: inv_admin
  POSTGRES_PASSWORD: change_me_inv_456
  POSTGRES_DB: inventory
```

### File 6: `05-inventory-db-headless.yaml`
```yaml
apiVersion: v1
kind: Service
metadata:
  name: inventory-db-headless # [CHAIN 1] Must match STS spec.serviceName!
  namespace: order-system
  labels:
    app: inventory-db
spec:
  clusterIP: None             # Headless Service for stable Pod DNS
  selector:
    app: inventory-db         # [CHAIN 1] Matches inventory-db Pod labels
  ports:
    - name: postgres
      port: 5432
      targetPort: 5432
```

### File 7: `06-inventory-db-sts.yaml`
```yaml
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: inventory-db
  namespace: order-system
  labels:
    app: inventory-db
spec:
  serviceName: inventory-db-headless  # [CHAIN 1] Links to Headless Service
  replicas: 1
  selector:
    matchLabels:
      app: inventory-db       # [CHAIN 4]
  template:
    metadata:
      labels:
        app: inventory-db     # [CHAIN 1 & 4]
    spec:
      containers:
        - name: postgres
          image: postgres:16-alpine
          ports:
            - name: postgres
              containerPort: 5432
          envFrom:
            - secretRef:
                name: inventory-db-auth  # [CHAIN 2]
          volumeMounts:
            - name: inv-data             # [CHAIN 3] Matches template below
              mountPath: /var/lib/postgresql/data
          resources:
            requests:
              cpu: "100m"
              memory: "256Mi"
            limits:
              cpu: "500m"
              memory: "512Mi"
  volumeClaimTemplates:
    - metadata:
        name: inv-data                   # [CHAIN 3] Creates inv-data-inventory-db-0
      spec:
        accessModes: ["ReadWriteOnce"]
        storageClassName: fast-ssd       # [CHAIN 3] Matches 00-fast-ssd-sc.yaml
        resources:
          requests:
            storage: 5Gi
```

### File 8: `07-nightly-stock-audit-cronjob.yaml`
```yaml
apiVersion: batch/v1
kind: CronJob
metadata:
  name: nightly-stock-audit
  namespace: order-system
  labels:
    app: nightly-stock-audit
spec:
  schedule: "0 2 * * *"       # Runs daily at 02:00 UTC
  concurrencyPolicy: Forbid   # Never overlap two stock audits
  successfulJobsHistoryLimit: 3
  failedJobsHistoryLimit: 1
  jobTemplate:
    spec:
      backoffLimit: 2
      ttlSecondsAfterFinished: 3600  # Auto-delete finished Job after 1h
      template:
        metadata:
          labels:
            app: nightly-stock-audit
        spec:
          restartPolicy: OnFailure       # Required: cannot be Always!
          containers:
            - name: stock-auditor
              image: busybox:1.36
              command:
                - sh
                - -c
                - "echo 'Auditing inventory-db-headless:5432... OK'"
```

### StatefulSet & Storage Connection Map

```text
[00-fast-ssd-sc.yaml: StorageClass fast-ssd]
       ^
       | (Chain 3: storageClassName: fast-ssd)
[03-customer-db-sts.yaml]                   [06-inventory-db-sts.yaml]
  serviceName: customer-db-headless           serviceName: inventory-db-headless
  volumeClaimTemplates: pg-data               volumeClaimTemplates: inv-data
    -> PVC: pg-data-customer-db-0               -> PVC: inv-data-inventory-db-0
  envFrom: customer-db-auth (Chain 2)         envFrom: inventory-db-auth (Chain 2)
       ^                                           ^
       | (Chain 1: clusterIP: None, :5432)         | (Chain 1: clusterIP: None, :5432)
[02-customer-db-headless.yaml]              [05-inventory-db-headless.yaml]
  DNS: customer-db-0.customer-db-headless     DNS: inventory-db-0.inventory-db-headless
```

---

## Section E: "Review the AI's Code" Audit Challenge

An AI assistant generated `labs/day-05/ai-audit-broken/db-and-audit-ai-pr.yaml` to create `customer-db` and `nightly-stock-audit`. **Find 3 subtle production bugs before reading the Answer Key.**

```yaml
apiVersion: v1
kind: Service
metadata:
  name: customer-db-headless
  namespace: order-system
spec:
  selector:
    app: customer-db
  ports:
    - port: 5432
      targetPort: 5432
---
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: customer-db
  namespace: order-system
spec:
  serviceName: customer-db-svc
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
            - name: pg-data
              mountPath: /var/lib/postgresql/data
  volumeClaimTemplates:
    - metadata:
        name: pg-data
      spec:
        accessModes: ["ReadWriteOnce"]
        storageClassName: fast-ssd
        resources:
          requests:
            storage: 5Gi
---
apiVersion: batch/v1
kind: CronJob
metadata:
  name: nightly-stock-audit
  namespace: order-system
spec:
  schedule: "0 2 * * *"
  jobTemplate:
    spec:
      template:
        spec:
          restartPolicy: Always
          containers:
            - name: stock-auditor
              image: busybox:1.36
              command: ["sh", "-c", "echo 'Audit complete'"]
```

### Audit Answer Key (3 Production Bugs Caught)

1. **Bug 1 — Headless Service Forgot `clusterIP: None`:**
   - **Where:** `Service/customer-db-headless` omits `clusterIP: None`.
   - **Why it breaks production:** <mark class="attn-highlight">Without `clusterIP: None`, per-Pod DNS records are never created—and `clusterIP` is immutable once set</mark>, so you must delete and recreate the Service!
   - **How to catch it fast:** Run `kubectl get svc customer-db-headless -n order-system`—if `CLUSTER-IP` shows an IP address instead of `None`, it is not headless.

2. **Bug 2 — StatefulSet `serviceName` Does Not Match Headless Service:**
   - **Where:** `StatefulSet.spec.serviceName` says `customer-db-svc`, while the Service is named `customer-db-headless`.
   - **Why it breaks production:** Even if `clusterIP: None` were set, the StatefulSet controller looks for a Service named `customer-db-svc` to register Pod DNS entries, breaking `DB_HOST=customer-db-headless`.
   - **How to catch it fast:** Compare `kubectl get sts customer-db -n order-system -o jsonpath='{.spec.serviceName}'` against `kubectl get svc -n order-system`.

3. **Bug 3 — Invalid `restartPolicy: Always` Inside a `CronJob`:**
   - **Where:** `CronJob.spec.jobTemplate.spec.template.spec.restartPolicy: Always`.
   - **Why it breaks production:** `kube-apiserver` **rejects** the CronJob on `kubectl apply` because Jobs and CronJobs must run to completion and only allow `OnFailure` or `Never`.
   - **How to catch it fast:** `kubectl apply` fails immediately with `Unsupported value: "Always": supported values: "OnFailure", "Never"`.

---

## Section F: CKA Exam Speed & Inspection Toolkit

| Goal | Command |
|---|---|
| List StatefulSets, PVCs, and Headless Services | `kubectl get sts,pvc,svc -n order-system` |
| Verify Headless Service has `CLUSTER-IP: None` | `kubectl get svc customer-db-headless -n order-system` |
| Check DaemonSets across all nodes | `kubectl get ds -A -o wide` |
| Create a one-off Job imperatively | `kubectl create job manual-audit -n order-system --image=busybox:1.36 -- echo "OK"` |
| Create a CronJob imperatively | `kubectl create cronjob nightly-stock-audit -n order-system --image=busybox:1.36 --schedule="0 2 * * *" -- echo "OK"` |
| Trigger a CronJob **immediately** without waiting for 2 AM | `kubectl create job --from=cronjob/nightly-stock-audit manual-audit-1 -n order-system` |
| Suspend or resume a CronJob | `kubectl patch cronjob nightly-stock-audit -n order-system -p '{"spec":{"suspend":true}}'` |
| Inspect Job completion & Pod logs | `kubectl logs job/manual-audit-1 -n order-system` |

---

## Section G: End-of-Day CKA Practice Exam Questions (2 Tasks)

Complete both tasks in `order-system` before checking the solutions.

### Task 1: Create and Manually Trigger the `nightly-stock-audit` CronJob (Target: 7 Minutes)
- **Namespace:** `order-system`.
- **Requirements:**
  1. Create a CronJob named `nightly-stock-audit` using image `busybox:1.36` that runs every day at `02:00` (`0 2 * * *`) and executes `sh -c "echo 'Stock Audit OK' && date"`.
  2. Set `concurrencyPolicy: Forbid` and `successfulJobsHistoryLimit: 3`.
  3. Trigger a manual Job named `audit-now` directly from `cronjob/nightly-stock-audit` so you can verify it runs cleanly right now.
  4. Save the output logs of `job/audit-now` to `/tmp/audit-now.log`.

### Task 2: Deploy a Node-Wide Log Agent DaemonSet (Target: 7 Minutes)
- **Namespace:** `order-system`.
- **Requirements:**
  1. Create a DaemonSet named `node-log-agent` using image `busybox:1.36` running `sleep 3600`.
  2. Label the Pods `app: node-log-agent`.
  3. Verify that the number of `READY` DaemonSet Pods equals the number of schedulable Worker Nodes in your cluster.

---

### Solution & Verification

<div class="callout-solution">
<strong>Task 1 Solution & Verification:</strong>

```bash
# 1-2. Generate CronJob YAML, add concurrencyPolicy & history limit, and apply
cat <<'EOF' | kubectl apply -f -
apiVersion: batch/v1
kind: CronJob
metadata:
  name: nightly-stock-audit
  namespace: order-system
spec:
  schedule: "0 2 * * *"
  concurrencyPolicy: Forbid
  successfulJobsHistoryLimit: 3
  jobTemplate:
    spec:
      template:
        spec:
          restartPolicy: OnFailure
          containers:
            - name: stock-auditor
              image: busybox:1.36
              command: ["sh", "-c", "echo 'Stock Audit OK' && date"]
EOF

# 3. Trigger manual Job immediately
kubectl create job --from=cronjob/nightly-stock-audit audit-now -n order-system
kubectl wait --for=condition=complete job/audit-now -n order-system --timeout=60s

# 4. Save logs to /tmp/audit-now.log
kubectl logs job/audit-now -n order-system > /tmp/audit-now.log
cat /tmp/audit-now.log
```
</div>

<div class="callout-solution">
<strong>Task 2 Solution & Verification:</strong>

```bash
cat <<'EOF' | kubectl apply -f -
apiVersion: apps/v1
kind: DaemonSet
metadata:
  name: node-log-agent
  namespace: order-system
spec:
  selector:
    matchLabels:
      app: node-log-agent
  template:
    metadata:
      labels:
        app: node-log-agent
    spec:
      containers:
        - name: agent
          image: busybox:1.36
          command: ["sleep", "3600"]
EOF

# Verify DESIRED == READY across Worker Nodes
kubectl get ds node-log-agent -n order-system
kubectl get pods -n order-system -l app=node-log-agent -o wide
```
</div>
