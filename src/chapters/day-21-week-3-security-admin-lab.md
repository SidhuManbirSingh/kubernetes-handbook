# Day 21: Week 3 Security & Cluster Admin Practice Lab

**CKA Exam Domains:** Cluster Architecture, Installation & Configuration (25%) + Workloads & Scheduling (15%)  
**Online Order System Focus:** Integrating RBAC (`cybercheck-sa`), `securityContext` & Pod Security Standards (`restricted`), Helm/Kustomize pre-deploy audits, and safe cluster maintenance (`customer-db-pdb`, `cordon`/`drain`, `kubeadm` cert checks, and `etcd` DR backups) inside `order-system`.

---

## Section A: Before You Read — Plain-English Keywords

Before you run this Week 3 capstone lab, let us review the key terms that connect security, hardening, and cluster administration.

| Keyword | Plain-English Meaning |
|---|---|
| **`ServiceAccount` (`cybercheck-sa`)** | The Pod-level identity inside `order-system` used by `cybercheck` to authenticate to `kube-apiserver`. |
| **Least-Privilege `Role`** | A namespaced permission slip granting only the exact `verbs` (`get`) and `resourceNames` (`cc-api-creds`) an app needs—nothing more. |
| **Pod Security Standards (`PSS`)** | Built-in Kubernetes admission rules (`privileged`, `baseline`, `restricted`) enforced at the namespace level using `pod-security.kubernetes.io/*` labels. |
| **`restricted` Profile** | The strictest PSS tier. It requires non-root users, dropped Linux capabilities (`ALL`), no privilege escalation, and a `RuntimeDefault` seccomp profile. |
| **`securityContext`** | The Pod-level and container-level YAML block where you configure `runAsNonRoot`, `readOnlyRootFilesystem`, and `capabilities.drop`. |
| **`PodDisruptionBudget` (`customer-db-pdb`)** | A maintenance guardrail (`minAvailable: 1`) that prevents `kubectl drain` from taking down all replicas of `customer-db` at once. |
| **Maintenance Window** | A planned sequence: save & verify `etcd` snapshot -> check `kubeadm certs` & PDBs -> `cordon` node -> `drain` node -> upgrade/patch -> `uncordon` node. |
| **Rendered Manifest Audit** | Running `helm template` or `kubectl kustomize` before deployment to verify every rendered Pod in `order-system` carries the right `serviceAccountName` and `restricted` `securityContext`. |
| **`kubectl auth can-i`** | A built-in dry-run permission tester that confirms whether `cybercheck-sa` can (or cannot) access a specific Secret. |
| **Defense in Depth** | Layering multiple independent protections (RBAC + PSS + `securityContext` + PDBs + `etcd` backups) so a single mistake never causes a breach or outage. |

---

## Section B: The Big Picture & Everyday Analogy

Over Week 3, you learned three pillars of senior Kubernetes administration: **Identity & RBAC** (Day 15), **Container Hardening & PSS** (Day 16), **Helm/Kustomize & CRDs** (Days 17–18), and **Cluster Upgrades & `etcd` Recovery** (Days 19–20). Today, we put all of them together in one realistic **Online Order System** production drill.

To see how these pieces protect `order-system` together, picture **upgrading a high-security bank branch while it stays open**:

1. **RBAC (`cybercheck-sa`) is the teller's keycard.** The fraud-check teller (`cybercheck`) can only open one specific drawer (`cc-api-creds` Secret)—not the entire vault.
2. **Pod Security Standards (`restricted`) is the building's dress code.** Nobody walks onto the floor wearing master-root keys (`runAsNonRoot: true`, `drop: ["ALL"]`, `seccompProfile: RuntimeDefault`). If an AI assistant generates an insecure Pod, the door guard rejects it before it ever starts.
3. **Helm & Kustomize audits are the blueprint inspection before construction.** Before deploying packaged `ecommerce` (Helm) or `shipping` (Kustomize) manifests into `order-system`, you render the final YAML (`helm template` / `kubectl kustomize`) to prove they obey both RBAC and `restricted` PSS.
4. **PDBs (`customer-db-pdb`) and `cordon`/`drain` are the shift handoff rules.** When the facilities team repairs a floor tile (`kubeadm` node upgrade), they check certificate health and never close the last open teller window (`minAvailable: 1`).
5. **`etcd` snapshots are the off-site vault backup.** Before touching any hardware, you save and verify a clean snapshot so you can recover `order-system` in minutes if anything goes wrong.

---

## Section C: Deep-Dive Textbook Walkthrough

In real CKA exams and production incident drills, problems rarely arrive neatly labeled "this is an RBAC bug" or "this is a drain bug." You must read multi-file YAML, spot where layers interact, and verify each layer independently.

### 1. Layer 1 — Namespace Hardening (`restricted` PSS)
Our `order-system` namespace enforces the `restricted` Pod Security Standard (`pod-security.kubernetes.io/enforce: restricted`). That means **every** Pod in `order-system`—including `cybercheck`, `ecommerce`, and `customer-db`—must pass four checks:

- `runAsNonRoot: true` (and never `runAsUser: 0`)
- `allowPrivilegeEscalation: false`
- `capabilities: { drop: ["ALL"] }`
- `seccompProfile: { type: RuntimeDefault }`

If a Deployment omits any of those fields, the Deployment object itself is created, **but <mark class="attn-highlight">the `ReplicaSet` fails to create Pods</mark>**! Always run `kubectl describe rs -n order-system` if a Deployment shows `0/1` Ready after applying PSS.

### 2. Layer 2 — Least-Privilege RBAC (`cybercheck-sa`)
Our `cybercheck` Deployment mounts `serviceAccountName: cybercheck-sa`. Through `cybercheck-read-secret` (`Role`) and `cybercheck-read-binding` (`RoleBinding`), `cybercheck-sa` is allowed to:

- `get` **only** the Secret named `cc-api-creds` in `order-system`
- **Denied** `list` or `watch` on all Secrets, and **denied** access in every other namespace

Always test both the positive case (`yes`) and the negative case (`no`) with `kubectl auth can-i`:

```bash
kubectl auth can-i get secret/cc-api-creds -n order-system \
  --as=system:serviceaccount:order-system:cybercheck-sa   # yes

kubectl auth can-i list secrets -n order-system \
  --as=system:serviceaccount:order-system:cybercheck-sa   # no
```

### 3. Layer 3 — Packaging Audits with Helm & Kustomize
In a real team, workloads arrive packaged via Helm (`labs/day-17/working/helm-ecommerce/`) or Kustomize (`labs/day-17/working/kustomize-shipping/overlays/prod/`). Before applying either into a `restricted` namespace, always render offline and audit the output:

```bash
# Audit rendered Helm output before installing into order-system
helm template ecommerce labs/day-17/working/helm-ecommerce \
  -n order-system | grep -E "serviceAccountName|runAsNonRoot|RuntimeDefault"

# Audit rendered Kustomize overlay before kubectl apply -k
kubectl kustomize labs/day-17/working/kustomize-shipping/overlays/prod \
  | grep -E "serviceAccountName|runAsNonRoot|RuntimeDefault"
```

### 4. Layer 4 — Safe Cluster Maintenance (`kubeadm` + `customer-db-pdb` + `etcd` DR)
Before draining a node for a `kubeadm` upgrade, an admin follows a strict four-step checklist:

1. **Snapshot `etcd` first:** Run `etcdctl snapshot save /opt/week3-pre-maint.db` (using the certs from `/etc/kubernetes/manifests/etcd.yaml`) and verify it with `etcdutl --write-out=table snapshot status`.
2. **Check `kubeadm` cert health & PDBs:** Run `sudo kubeadm certs check-expiration` on the control plane and verify `customer-db-pdb` (`minAvailable: 1`) has `ALLOWED DISRUPTIONS >= 1`.
3. **Drain, patch, and uncordon:** Run `kubectl drain <node> --ignore-daemonsets --delete-emptydir-data`, perform the `kubeadm upgrade node` + `kubelet` upgrade, and finish with `kubectl uncordon <node>`.
4. **Know your restore path:** If anything corrupts cluster state, restore `/opt/week3-pre-maint.db` with `etcdutl snapshot restore --data-dir=/var/lib/etcd-restored` and update `hostPath.path` in `/etc/kubernetes/manifests/etcd.yaml`.

<div class="callout-interview">
<strong>Hire-Ready Interview Signal:</strong> If an interviewer asks, <em>"You applied a hardened Deployment into a namespace with Pod Security Standards set to restricted, and kubectl get deploy shows 0/1 Ready with no Pods listed. What happened and how do you prove it?"</em> answer clearly: <strong>"The Deployment controller passed admission, but the ReplicaSet controller's Pod creation requests were rejected by the Pod Security Admission controller. I would run kubectl get events -n order-system or kubectl describe rs to see the exact restricted policy violation—usually missing seccompProfile.type: RuntimeDefault, allowPrivilegeEscalation: false, or capabilities.drop: [ALL]."</strong>
</div>

---

## Section D: Multi-File Code Walkthrough & Connection Map

Here is the complete, unified `order-system` Week 3 stack combining Namespace PSS, RBAC (`cybercheck-sa`), hardened `cybercheck` Deployment, and `customer-db-pdb`.

### File 1: `working/order-system-pss-rbac.yaml`
Enforces `restricted` PSS on `order-system` and creates least-privilege RBAC for `cybercheck-sa`.

```yaml
apiVersion: v1
kind: Namespace
metadata:
  name: order-system
  labels:
    pod-security.kubernetes.io/enforce: restricted
    pod-security.kubernetes.io/enforce-version: latest
    pod-security.kubernetes.io/warn: restricted
---
apiVersion: v1
kind: ServiceAccount
metadata:
  name: cybercheck-sa
  namespace: order-system
---
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata:
  name: cybercheck-read-secret
  namespace: order-system
rules:
  - apiGroups: [""]
    resources: ["secrets"]
    resourceNames: ["cc-api-creds"]    # Scoped strictly to 1 Secret
    verbs: ["get"]                     # No list, watch, or update
---
apiVersion: rbac.authorization.k8s.io/v1
kind: RoleBinding
metadata:
  name: cybercheck-read-binding
  namespace: order-system
subjects:
  - kind: ServiceAccount
    name: cybercheck-sa
    namespace: order-system
roleRef:
  kind: Role
  name: cybercheck-read-secret
  apiGroup: rbac.authorization.k8s.io
```

### File 2: `working/cybercheck-hardened-deploy.yaml`
A `restricted`-compliant Deployment using `cybercheck-sa` and non-root `securityContext`.

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: cybercheck
  namespace: order-system
spec:
  replicas: 2                          # Survives single-node drain
  selector:
    matchLabels:
      app: cybercheck
  template:
    metadata:
      labels:
        app: cybercheck
    spec:
      serviceAccountName: cybercheck-sa
      securityContext:
        runAsNonRoot: true             # Required by PSS restricted
        runAsUser: 10001               # Explicit non-root UID
        seccompProfile:
          type: RuntimeDefault         # Required by PSS restricted
      containers:
        - name: cybercheck
          image: nginxinc/nginx-unprivileged:1.27-alpine
          ports:
            - containerPort: 8081
          securityContext:
            allowPrivilegeEscalation: false
            capabilities:
              drop: ["ALL"]            # Drops all Linux capabilities
```

### File 3: `working/customer-db-pdb.yaml`
Protects `customer-db` (`minAvailable: 1`) during Week 3 `kubeadm` node drains.

```yaml
apiVersion: policy/v1
kind: PodDisruptionBudget
metadata:
  name: customer-db-pdb
  namespace: order-system
spec:
  minAvailable: 1                      # Keeps >= 1 DB Pod up during drain
  selector:
    matchLabels:
      app: customer-db
```

### The 4 File-Connection Chains Map (Week 3 Security & Admin)

```
[1] Traffic & Availability (PSS + PDB + Drain)
  Namespace (order-system: enforce=restricted) -> gates Pod securityContext
  kubectl drain <node> -> checks customer-db-pdb (minAvailable: 1)

[2] Config/Secret & Audit (Helm / Kustomize -> Secrets)
  helm template / kubectl kustomize -> audit rendered YAML before apply
  Secret cc-api-creds (API_KEY) -> mounted by cybercheck

[3] Storage & Disaster Recovery (etcd)
  etcdctl snapshot save -> /opt/etcd-backup.db -> etcdutl snapshot restore
     └──> Protects entire order-system (RBAC, Deployments, PDBs, Secrets)

[4] Identity & RBAC Chain
  Deployment (cybercheck) ──serviceAccountName──> ServiceAccount (cybercheck-sa)
     └──> RoleBinding (cybercheck-read-binding) ──> Role (cybercheck-read-secret)
            └──> Grants ONLY `get` on Secret `cc-api-creds` in `order-system`
```

---

## Section E: "Review the AI's Code" Audit Challenge

An AI assistant tried to bundle the Week 3 `cybercheck` Deployment and `customer-db-pdb` into one file for `order-system`. Review `ai-audit-broken/week3-capstone-ai.yaml` carefully—there are **three subtle production bugs** spanning RBAC, PSS, and PDBs!

```yaml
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
      serviceAccountName: default      # BUG 1? Wrong ServiceAccount!
      securityContext:
        runAsNonRoot: false            # BUG 2? Violates PSS restricted!
      containers:
        - name: cybercheck
          image: nginx:1.27-alpine     # Runs as root (UID 0) by default!
          securityContext:
            allowPrivilegeEscalation: true  # BUG 2! Violates PSS restricted!
---
apiVersion: policy/v1
kind: PodDisruptionBudget
metadata:
  name: customer-db-pdb
  namespace: default                   # BUG 3? Wrong namespace for PDB!
spec:
  minAvailable: 1
  selector:
    matchLabels:
      app: customer-db
```

### Audit Answer Key (3 Production Bugs Caught)

1. **Bug 1 — Uses `serviceAccountName: default` Instead of `cybercheck-sa`:**
   - **Where:** `Deployment.spec.template.spec.serviceAccountName: default`.
   - **Why it breaks production:** Our least-privilege `RoleBinding` grants `get` on `cc-api-creds` to `cybercheck-sa`, not `default`. Running as `default` causes `403 Forbidden` errors when `cybercheck` tries to read its API credentials.
   - **How to fix it:** Set `serviceAccountName: cybercheck-sa`.

2. **Bug 2 — Violates `restricted` Pod Security Standards (`runAsNonRoot: false`, `allowPrivilegeEscalation: true`, Missing `drop: ["ALL"]` & `seccompProfile`):**
   - **Where:** Pod and container `securityContext` plus root `nginx:1.27-alpine` image.
   - **Why it breaks production:** Because `order-system` enforces `restricted` PSS, the `ReplicaSet` will be blocked from creating any Pods (`0/2` Ready forever).
   - **How to fix it:** Use a non-root image (`nginxinc/nginx-unprivileged:1.27-alpine`), set `runAsNonRoot: true`, `runAsUser: 10001`, `seccompProfile.type: RuntimeDefault`, `allowPrivilegeEscalation: false`, and `capabilities.drop: ["ALL"]`.

3. **Bug 3 — <mark class="attn-highlight">`customer-db-pdb` Created in `default` Instead of `order-system`</mark>:**
   - **Where:** `PodDisruptionBudget.metadata.namespace: default`.
   - **Why it breaks production:** A `PodDisruptionBudget` is **namespaced**—it only protects Pods in its own namespace. Placing `customer-db-pdb` in `default` leaves `customer-db` in `order-system` completely unprotected during `kubectl drain`!
   - **How to fix it:** Set `metadata.namespace: order-system`.

---

## Section F: CKA Exam Speed & Inspection Toolkit

Use this Week 3 combined checklist to debug RBAC, PSS, PDBs, and `etcd` in seconds during the exam.

### Fast Week 3 Troubleshooting Commands

| Symptom | Fast Diagnostic Command |
|---|---|
| Deployment stuck at `0/2` Ready in PSS namespace | `kubectl describe rs -n order-system \| tail -n 25` |
| App gets `403 Forbidden` from API server | `kubectl auth can-i get secret/cc-api-creds -n order-system --as=system:serviceaccount:order-system:cybercheck-sa` |
| `kubectl drain` hangs on a Pod | `kubectl get pdb -n order-system` (check `ALLOWED DISRUPTIONS`) |
| Check node status & unschedulable taint | `kubectl get nodes -o wide` |
| Verify `etcd` snapshot before maintenance | `sudo etcdutl --write-out=table snapshot status /opt/etcd-backup.db` |
| Audit Helm / Kustomize output before apply | `helm template ... -n order-system` / `kubectl kustomize overlays/prod` |
| Check control-plane certificate expiration | `sudo kubeadm certs check-expiration` |
| List all RoleBindings in `order-system` | `kubectl get role,rolebinding -n order-system` |

---

## Section G: End-of-Day CKA Practice Exam Questions (2 Tasks)

Time yourself strictly (15 minutes total for both tasks) to simulate real CKA exam pressure.

### Task 1: Deploy & Verify Hardened `cybercheck` + Kustomize `shipping` Audit (Target: 8 Minutes)
- **Context:** Prepare `order-system` with `restricted` PSS, `cybercheck-sa` RBAC, the hardened `cybercheck` Deployment, and audit the Day 17 Kustomize `shipping` overlay before deploying.
- **Requirements:**
  1. Apply `labs/day-21/working/order-system-pss-rbac.yaml`, `cybercheck-hardened-deploy.yaml`, and `customer-db-pdb.yaml`.
  2. Create Secret `cc-api-creds` in `order-system` (`--from-literal=API_KEY=week3-secret`).
  3. Verify `cybercheck` reaches `2/2` Ready under `restricted` PSS, and confirm `kubectl auth can-i` returns `yes` for `get secret/cc-api-creds` and `no` for `list secrets` as `cybercheck-sa`.
  4. Render `labs/day-17/working/kustomize-shipping/overlays/prod` with `kubectl kustomize` and confirm the rendered `shipping` Deployment passes `restricted` PSS (`runAsNonRoot: true`, `RuntimeDefault`, `drop: ["ALL"]`).

### Task 2: Pre-Maintenance `etcd` Backup, Cert Check & Safe Node Drain Drill (Target: 7 Minutes)
- **Context:** A worker node needs maintenance while `order-system` stays online.
- **Requirements:**
  1. On a `kubeadm` control plane, take an `etcd` snapshot to `/opt/week3-pre-maint.db` (using certs from `/etc/kubernetes/manifests/etcd.yaml`), verify it with `etcdutl --write-out=table snapshot status`, and run `sudo kubeadm certs check-expiration`.
  2. Verify `customer-db-pdb` exists in `order-system` with `minAvailable: 1` (if `customer-db` was removed earlier, re-apply `labs/day-19/working/customer-db-pdb.yaml` and wait for `2/2` Ready so `ALLOWED DISRUPTIONS` is `1`).
  3. Cordon a worker node (`kubectl cordon <worker-node>`), drain it (`kubectl drain <worker-node> --ignore-daemonsets --delete-emptydir-data`), then uncordon it (`kubectl uncordon <worker-node>`) and save `kubectl get nodes` output to `/tmp/week3-nodes-ready.txt`.

---

### Solution & Verification

<div class="callout-solution">
<strong>Task 1 Solution & Verification:</strong>

```bash
# 1. Apply PSS, RBAC, hardened Deployment, and PDB
kubectl apply -f labs/day-21/working/

# 2. Create the target Secret
kubectl create secret generic cc-api-creds -n order-system \
  --from-literal=API_KEY=week3-secret --dry-run=client -o yaml \
  | kubectl apply -f -

# 3. Verify Deployment is 2/2 Ready under restricted PSS
kubectl rollout status deployment/cybercheck -n order-system
kubectl get pods -n order-system -l app=cybercheck

# 4. Verify least-privilege RBAC
kubectl auth can-i get secret/cc-api-creds -n order-system \
  --as=system:serviceaccount:order-system:cybercheck-sa
# Expected: yes

kubectl auth can-i list secrets -n order-system \
  --as=system:serviceaccount:order-system:cybercheck-sa
# Expected: no

# 5. Audit Day 17 Kustomize shipping overlay for restricted PSS fields
kubectl kustomize labs/day-17/working/kustomize-shipping/overlays/prod \
  | grep -E "namespace:|runAsNonRoot:|RuntimeDefault|ALL"
```
</div>

<div class="callout-solution">
<strong>Task 2 Solution & Verification:</strong>

```bash
# 1. Pre-maintenance etcd snapshot & kubeadm cert check (on control plane)
sudo ETCDCTL_API=3 etcdctl \
  --endpoints=https://127.0.0.1:2379 \
  --cacert=/etc/kubernetes/pki/etcd/ca.crt \
  --cert=/etc/kubernetes/pki/etcd/server.crt \
  --key=/etc/kubernetes/pki/etcd/server.key \
  snapshot save /opt/week3-pre-maint.db
sudo etcdutl --write-out=table snapshot status /opt/week3-pre-maint.db
sudo kubeadm certs check-expiration

# 2. Confirm customer-db & PDB in order-system (re-apply Day 19 file if needed)
kubectl get statefulset customer-db -n order-system \
  || kubectl apply -f labs/day-19/working/customer-db-pdb.yaml
kubectl rollout status statefulset/customer-db -n order-system
kubectl get pdb customer-db-pdb -n order-system

# 3. Cordon and drain target worker node (replace <worker-node>)
kubectl cordon <worker-node>
kubectl drain <worker-node> --ignore-daemonsets --delete-emptydir-data
kubectl get nodes

# 4. Uncordon and record final node state
kubectl uncordon <worker-node>
kubectl get nodes > /tmp/week3-nodes-ready.txt
cat /tmp/week3-nodes-ready.txt
```
</div>
