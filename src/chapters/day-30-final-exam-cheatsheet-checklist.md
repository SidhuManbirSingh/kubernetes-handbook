# Day 30: Final Exam-Day Cheatsheet, Command Reference & Pre-Exam Mental Checklist

**CKA Exam Domain:** All 5 CKA Domains (100%) + Technical Job-Interview Readiness  
**Online Order System Focus:** Complete 7-component `order-system` architecture (`Gateway/HTTPRoute`, `ecommerce`, `customer-db`, `cybercheck`, external Credit Card API, `shipping`, `inventory-db`), `fast-ssd` StorageClass, RBAC SAs, NetworkPolicies, PDB, and HPA.

---

## Section A: Before You Read — Plain-English Keywords

Before you walk into the exam or a Kubernetes engineering interview, keep these ten essential terms sharp.

| Keyword | Plain-English Meaning |
|---|---|
| **PSI Secure Browser** | The proctored remote desktop environment where you take the CKA exam, with one terminal and one allowed documentation tab (`kubernetes.io/docs`). |
| **Context Switching** | Running `kubectl config use-context <name>` at the start of every single exam question so you never edit the wrong cluster. |
| **Imperative Scaffolding** | Using `kubectl create ... --dry-run=client -o yaml > file.yaml` to generate 90% of a manifest in 3 seconds, then editing only what is needed. |
| **`etcd` Snapshot & Restore** | Saving (`etcdctl snapshot save`) and rebuilding (`etcdutl snapshot restore`) the cluster's key-value brain to a new `--data-dir`. |
| **`kubeadm` Upgrade Sequence** | <mark class="attn-highlight">`kubectl drain` BEFORE `kubeadm upgrade apply`</mark>: `kubectl drain` -> `apt-mark unhold` -> `apt install kubeadm` -> `kubeadm upgrade apply` -> upgrade `kubelet` & `kubectl` -> `uncordon`. |
| **4 File-Connection Chains** | The four seams connecting every Kubernetes app: `[1] Traffic`, `[2] Config/Secret`, `[3] Storage`, and `[4] Identity`. |
| **Liveness vs Readiness Probe** | **Readiness** removes a busy Pod from `Service` traffic; **Liveness** restarts a deadlocked container. |
| **PDB (`PodDisruptionBudget`)** | Guarantees a minimum number of healthy Pods during voluntary disruptions like `kubectl drain`. |
| **HPA (`HorizontalPodAutoscaler`)** | Automatically scales replicas up/down based on CPU/memory `requests` (never `limits`). |
| **STAR Interview Story** | Explaining a real Kubernetes outage using **Situation, Task, Action, Result**—with exact `kubectl` commands and root causes. |

---

## Section B: The Big Picture & Everyday Analogy

You have spent 29 days building, reading, breaking, and fixing Kubernetes clusters. On Day 30, you do not need new theory—you need **a pilot's laminated pre-flight checklist**.

Think of Day 30 like **stepping into the cockpit before takeoff**:

1. **Muscle memory beats memorization.** Airline pilots do not memorize 400 pages of manual from scratch before every flight; they run a 1-page checklist in the exact same order every time (`use-context`, `alias k=kubectl`, verify with `k get`).
2. **Every exam task maps to one of five boxes.** Whether a question asks for an `etcd` restore, a `NetworkPolicy`, or a broken `kubelet`, you already solved it in Days 1–29 inside `order-system`.
3. **The same skills win job interviews.** Passing the CKA proves you can operate Kubernetes under pressure. Explaining how the 7 components of `order-system` connect proves you can design, audit, and debug real production systems on Day 1 of the job.

---

## Section C: Deep-Dive Textbook Walkthrough

### 1. The Ultimate CKA Exam-Day Command Cheatsheet

#### A. Cluster Architecture, RBAC & Maintenance (25%)
- **Context & Namespace:**
  - `kubectl config use-context <cluster-ctx>`
  - `kubectl config set-context --current --namespace=order-system`
- **RBAC in 15 Seconds:**
  - `k create sa order-bot -n order-system`
  - `k create role order-read -n order-system --verb=get,list,watch --resource=pods,svc`
  - `k create rolebinding order-bind -n order-system --role=order-read --serviceaccount=order-system:order-bot`
  - Verify: `k auth can-i list pods --as=system:serviceaccount:order-system:order-bot -n order-system`
- **`etcd` Backup & Restore:**
  - Backup: `ETCDCTL_API=3 etcdctl snapshot save /tmp/snap.db --endpoints=https://127.0.0.1:2379 --cacert=/etc/kubernetes/pki/etcd/ca.crt --cert=/etc/kubernetes/pki/etcd/server.crt --key=/etc/kubernetes/pki/etcd/server.key`
  - Restore: `etcdutl snapshot restore /tmp/snap.db --data-dir=/var/lib/etcd-restored` -> update `hostPath.path` in `/etc/kubernetes/manifests/etcd.yaml`.
- **`kubeadm` Upgrade (Control Plane):**
  1. `kubectl drain <node> --ignore-daemonsets`
  2. `apt-mark unhold kubeadm && apt-get update && apt-get install -y kubeadm=1.31.x-* && apt-mark hold kubeadm`
  3. `kubeadm upgrade plan` -> `kubeadm upgrade apply v1.31.x`
  4. `apt-mark unhold kubelet kubectl && apt-get install -y kubelet=1.31.x-* kubectl=1.31.x-* && apt-mark hold kubelet kubectl`
  5. `systemctl daemon-reload && systemctl restart kubelet && kubectl uncordon <node>`

#### B. Workloads & Scheduling (15%)
- **Imperative Pod / Deployment / Job / CronJob:**
  - `k run probe --image=busybox:1.36 $do -- sleep 3600 > pod.yaml`
  - `k create deploy ecommerce --image=nginx:1.27 --replicas=3 --port=8080 $do > deploy.yaml`
  - `k create job cleanup --image=busybox:1.36 $do -- sh -c "echo done" > job.yaml`
  - `k create cronjob nightly --image=busybox:1.36 --schedule="0 2 * * *" $do -- echo hi > cj.yaml`
- **Rollouts, PDB & HPA:**
  - `k set image deploy/ecommerce nginx=nginx:1.27 -n order-system`
  - `k rollout undo deploy/ecommerce -n order-system`
  - `k create pdb ecommerce-pdb -n order-system --selector=app=ecommerce --min-available=1`
  - `k autoscale deploy ecommerce -n order-system --min=2 --max=6 --cpu-percent=70`

#### C. Services, Gateway API & NetworkPolicies (20%)
- **Expose & Inspect:**
  - `k expose deploy ecommerce -n order-system --name=ecommerce-svc --port=80 --target-port=8080`
  - `k get endpointslices -n order-system -l kubernetes.io/service-name=ecommerce-svc`
- **DNS & Connectivity Test:**
  - `k run net --rm -it --image=busybox:1.36 -n order-system --restart=Never -- nslookup customer-db-svc`
- **NetworkPolicy Golden Rule:**
  - If `policyTypes` includes `Egress`, <mark class="attn-highlight">ALWAYS allow UDP/TCP port `53` to `kube-dns`</mark>!
  - Empty `podSelector: {}` in `spec` selects **all Pods** in the namespace.

#### D. Storage (10%)
- **Key Storage Facts:**
  - `StorageClass` with `volumeBindingMode: WaitForFirstConsumer` waits for a Pod before binding the PVC.
  - `PV` + `PVC` must match on `storageClassName`, `accessModes` (`ReadWriteOnce`), and capacity (`PV >= PVC`).
  - PVCs are immutable after creation—if `storageClassName` is wrong, delete and recreate the PVC.

#### E. Troubleshooting Decision Tree (30%)
1. **Cluster unreachable (`connection refused: 6443`)?** SSH to control plane -> check `crictl ps -a` -> inspect `/etc/kubernetes/manifests/kube-apiserver.yaml` and `etcd.yaml`.
2. **Node `NotReady`?** SSH to node -> `systemctl status kubelet containerd` -> `journalctl -u kubelet -n 50 --no-pager`.
3. **Pod `Pending`?** `k describe pod` -> check Events for Taints, `nodeSelector`, `Insufficient cpu/memory`, `ResourceQuota`, or unbound `PVC`.
4. **Pod `CrashLoopBackOff` / `Error`?** `k logs <pod> --previous` and `k describe pod` -> check missing ConfigMap/Secret keys, bad command, or aggressive `livenessProbe`.
5. **Service unreachable?** `k get endpointslices` -> check `Service.selector` vs `Pod.labels`, `targetPort` vs `containerPort`, CoreDNS, and `NetworkPolicy`.

---

### 2. Official CNCF CKA Curriculum Coverage Matrix (100% Verified)

Before exam day, verify at a glance that every single domain and sub-competency on the official 2025/2026 CNCF CKA curriculum is covered in this 30-day handbook:

| CNCF CKA Domain (Weight) | Official CNCF CKA Sub-Competency | Covered In Handbook |
|---|---|---|
| **Cluster Architecture, Installation & Configuration (25%)** | Manage Role-Based Access Control (RBAC) & CSRs | Days 15, 21, 27, 28, 29, 30 |
| **Cluster Architecture (25%)** | Prepare underlying infrastructure for installing a cluster | Days 1, 19 |
| **Cluster Architecture (25%)** | Create and manage Kubernetes clusters using `kubeadm` | Days 19, 21, 27 |
| **Cluster Architecture (25%)** | Manage cluster lifecycle (upgrades, TLS certs, cordon & drain) | Days 19, 21, 24, 27, 30 |
| **Cluster Architecture (25%)** | Implement and configure a highly-available control plane | Days 1, 19, 20 |
| **Cluster Architecture (25%)** | Use Helm and Kustomize to install cluster components | Days 17, 21, 27, 29 |
| **Cluster Architecture (25%)** | Understand extension interfaces (CNI, CSI, CRI) | Days 1, 8, 11, 19, 23, 24 |
| **Cluster Architecture (25%)** | Understand CRDs, install and configure Operators | Days 18, 21, 29 |
| **Cluster Architecture (25%)** | Perform `etcd` backup and restore | Days 20, 21, 27, 29, 30 |
| **Workloads & Scheduling (15%)** | Deployments, rolling updates, and rollbacks | Days 4, 7, 27 |
| **Workloads & Scheduling (15%)** | Use ConfigMaps and Secrets to configure applications | Days 6, 7, 22, 27 |
| **Workloads & Scheduling (15%)** | Configure workload autoscaling (HPA `autoscaling/v2`, VPA) | Days 10, 25, 27, 29, 30 |
| **Workloads & Scheduling (15%)** | Self-healing primitives (Pods, StatefulSets, DaemonSets, Jobs, Probes, PDB) | Days 3, 4, 5, 7, 9, 27, 30 |
| **Workloads & Scheduling (15%)** | Pod admission & scheduling (requests/limits, affinity, taints, Quota, PSS) | Days 9, 10, 16, 27, 29 |
| **Services & Networking (20%)** | Understand connectivity between Pods & CNI | Days 11, 13, 14, 23 |
| **Services & Networking (20%)** | Define and enforce `NetworkPolicies` (Ingress/Egress + DNS `:53`) | Days 13, 14, 23, 27, 28, 29, 30 |
| **Services & Networking (20%)** | ClusterIP, NodePort, LoadBalancer, Headless Services & `EndpointSlices` | Days 11, 14, 23, 27, 29 |
| **Services & Networking (20%)** | Use Gateway API (`GatewayClass`, `Gateway`, `HTTPRoute`, canary splits) | Days 12, 14, 23, 27, 29, 30 |
| **Services & Networking (20%)** | Use Ingress controllers and `Ingress` resources (TLS / cert-manager) | Days 12, 14, 23 |
| **Services & Networking (20%)** | Understand and use CoreDNS | Days 11, 14, 23, 29 |
| **Storage (10%)** | Implement `StorageClasses` & dynamic provisioning (`WaitForFirstConsumer`) | Days 8, 14, 27, 29, 30 |
| **Storage (10%)** | Configure volume types, access modes (`RWO`/`ROX`/`RWX`) & reclaim policies | Days 8, 14, 27 |
| **Storage (10%)** | Manage PVs, PVCs, binding, PVC expansion/resizing & `volumeClaimTemplates` | Days 5, 8, 14, 27, 29 |
| **Troubleshooting (30%)** | Troubleshoot clusters & nodes (`NotReady`, `kubelet`, `containerd`, certs) | Days 24, 27, 29, 30 |
| **Troubleshooting (30%)** | Troubleshoot control plane components (static pods, `etcd`, `crictl`) | Days 23, 24, 27, 29 |
| **Troubleshooting (30%)** | Monitor cluster & app resource usage (`metrics-server`, `kubectl top`, Events) | Days 25, 29 |
| **Troubleshooting (30%)** | Manage container output streams (`kubectl logs`, sidecars, `kubectl debug`) | Days 3, 22, 25, 27, 29 |
| **Troubleshooting (30%)** | Troubleshoot Services, CNI, CoreDNS, NetworkPolicies, Gateway & Ingress | Days 14, 23, 27, 28, 29 |
| **Troubleshooting (30%)** | Troubleshoot workloads (`Pending`, `ImagePullBackOff`, `OOMKilled`, probes) | Days 22, 27, 28, 29 |

---

### 3. Pre-Exam Mental & Logistics Checklist

- **24 Hours Before:**
  - Verify your government ID matches your Linux Foundation profile name exactly.
  - Test your webcam, microphone, and clean desk (no second monitors, no notes, no smartwatches).
  - Sleep 7+ hours; last-minute cramming hurts troubleshooting focus.
- **First 2 Minutes of Exam:**
  - Set `alias k=kubectl`, `export do="--dry-run=client -o yaml"`, `export now="--force --grace-period=0"`, and bash completion.
  - Open one browser tab to `https://kubernetes.io/docs/home/` (bookmark mental keywords: `networkpolicy`, `httproute`, `etcd`, `persistentvolume`).
- **Minutes 2 to 110 (Execution):**
  - Run `kubectl config use-context ...` at the start of **every** question.
  - Never spend > 7 minutes stuck on one task—flag it, move on, and sweep all easy 4%–6% tasks first.
- **Final 10 Minutes (Verification):**
  - Revisit flagged tasks and verify every file path (`/tmp/...`, `/opt/...`) and running Pod status.

---

### 4. Kubernetes Job-Interview Cheatsheet (Top 10 Questions + Online Order System Pitch)

When an interviewer asks *"Tell me about a Kubernetes system you built or operated"*, walk through our **Online Order System (`order-system`)** in 60 seconds:

> *"In `order-system`, external HTTPS traffic enters through a Gateway API `Gateway` and `HTTPRoute` into `ecommerce`, which is protected by an HPA and a PDB. `ecommerce` writes orders to `customer-db` (backed by `fast-ssd` storage) and calls `cybercheck` for fraud scoring against an external Credit Card API. `shipping` fulfills orders against `inventory-db`. Every service runs with least-privilege `ServiceAccounts`, non-root `securityContext`, and zero-trust `NetworkPolicies` allowing only required ports plus DNS port 53."*

Keep these crisp 1-sentence answers ready for the top 10 interview questions:
1. **What happens when you run `kubectl apply`?** `kube-apiserver` authenticates, authorizes (RBAC), validates/mutates (admission), writes to `etcd`, and controllers reconcile reality to match.
2. **Pod stuck in `Pending`?** Either no node satisfies CPU/memory/taints/affinity (`kube-scheduler`), or a `WaitForFirstConsumer`/mismatched `PVC` cannot bind.
3. **Pod in `CrashLoopBackOff`?** The container starts and exits non-zero; check `kubectl logs --previous` and `kubectl describe pod` for missing Secrets, bad commands, or failing `livenessProbe`.
4. **Difference between `Deployment` and `StatefulSet`?** `Deployment` manages interchangeable stateless Pods; `StatefulSet` gives stable DNS names (`db-0`), ordered startup, and dedicated PVCs per replica.
5. **How does `Service` discovery work?** CoreDNS resolves `<svc>.<ns>.svc.cluster.local` to a ClusterIP, and `kube-proxy` routes packets to healthy Pod IPs listed in `EndpointSlices`.
6. **Why did `NetworkPolicy` break outbound API calls?** Adding `Egress` policy blocks all outbound traffic by default—including CoreDNS on UDP/TCP port `53` unless explicitly allowed.
7. **Liveness vs Readiness vs Startup probes?** Startup waits for slow boots; Readiness gates `Service` traffic; Liveness restarts deadlocked containers.
8. **How do you drain a node safely?** `kubectl drain <node> --ignore-daemonsets --delete-emptydir-data`, which respects `PodDisruptionBudgets` before evicting Pods.
9. **How do you audit AI-generated Kubernetes YAML?** Validate with `--dry-run=server`, then verify the 4 connection seams: RBAC scope, Storage binding, Selector/Port alignment, and NetworkPolicy DNS egress.
10. **What if `kube-apiserver` is down?** `kubectl` cannot connect, so SSH to the control plane, inspect `/etc/kubernetes/manifests/kube-apiserver.yaml`, and check container logs via `crictl ps -a` / `crictl logs`.

<div class="callout-interview">
<strong>Hire-Ready Interview Signal:</strong> Engineers who pass the CKA and can clearly trace the <strong>4 File-Connection Chains</strong> (`[1] Traffic`, `[2] Config/Secret`, `[3] Storage`, and `[4] Identity`) stand out immediately in interviews—because they debug root causes systematically instead of guessing.
</div>

---

## Section D: Multi-File Code Walkthrough & Connection Map

Inspect the four golden reference manifests in `labs/day-30/working/` representing the complete `order-system` blueprint.

### File 1: `00-order-system-namespace-rbac.yaml`
```yaml
apiVersion: v1
kind: Namespace
metadata:
  name: order-system                  # [LINK D] Isolates the entire system
---
apiVersion: v1
kind: ServiceAccount
metadata:
  name: ecommerce-sa                  # [LINK A] Used by ecommerce Deployment
  namespace: order-system
---
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata:
  name: ecommerce-config-reader       # [LINK A] Least-privilege Role
  namespace: order-system
rules:
  - apiGroups: [""]
    resources: ["configmaps"]
    verbs: ["get", "list"]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: RoleBinding
metadata:
  name: ecommerce-config-bind
  namespace: order-system
subjects:
  - kind: ServiceAccount
    name: ecommerce-sa                # [LINK A] Matches ServiceAccount
    namespace: order-system
roleRef:
  apiGroup: rbac.authorization.k8s.io
  kind: Role
  name: ecommerce-config-reader       # [LINK A] Matches Role
```

### File 2: `01-order-system-storage-db.yaml`
```yaml
apiVersion: storage.k8s.io/v1
kind: StorageClass
metadata:
  name: fast-ssd                      # [LINK B] Referenced by inventory-db-pvc
provisioner: kubernetes.io/no-provisioner
volumeBindingMode: WaitForFirstConsumer
---
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: inventory-db-pvc              # [LINK B] Bound to inventory-db
  namespace: order-system             # [LINK D]
spec:
  accessModes:
    - ReadWriteOnce
  storageClassName: fast-ssd          # [LINK B] Matches StorageClass
  resources:
    requests:
      storage: 5Gi
```

### File 3: `02-ecommerce-deploy-svc-hpa.yaml`
```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: ecommerce                     # [LINK C] Targeted by HPA
  namespace: order-system             # [LINK D]
spec:
  replicas: 2
  selector:
    matchLabels:
      app: ecommerce                  # [LINK C] Matches template labels
  template:
    metadata:
      labels:
        app: ecommerce                # [LINK C] Matched by Service/NetPol/PDB
    spec:
      serviceAccountName: ecommerce-sa # [LINK A] Uses least-privilege SA
      containers:
        - name: ecommerce
          image: nginxinc/nginx-unprivileged:1.27
          ports:
            - containerPort: 8080     # [LINK C] Matches Service targetPort
          resources:
            requests:
              cpu: 100m               # Required for HPA
              memory: 128Mi
          readinessProbe:
            tcpSocket:
              port: 8080
            initialDelaySeconds: 3
---
apiVersion: v1
kind: Service
metadata:
  name: ecommerce-svc
  namespace: order-system             # [LINK D]
spec:
  selector:
    app: ecommerce                    # [LINK C] Matches Pod label
  ports:
    - port: 80
      targetPort: 8080                # [LINK C] Matches containerPort 8080
---
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: ecommerce-hpa
  namespace: order-system             # [LINK D]
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: ecommerce                   # [LINK C] Matches Deployment name
  minReplicas: 2
  maxReplicas: 6
  metrics:
    - type: Resource
      resource:
        name: cpu
        target:
          type: Utilization
          averageUtilization: 70
```

### File 4: `03-order-system-netpol-pdb.yaml`
```yaml
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: ecommerce-to-dbs
  namespace: order-system             # [LINK D]
spec:
  podSelector:
    matchLabels:
      app: ecommerce                  # [LINK C] Applies to ecommerce Pods
  policyTypes:
    - Egress
  egress:
    - to:
        - podSelector:
            matchLabels:
              app: customer-db        # Allows ecommerce -> customer-db:5432
      ports:
        - protocol: TCP
          port: 5432
    - to:
        - namespaceSelector:
            matchLabels:
              kubernetes.io/metadata.name: kube-system
          podSelector:
            matchLabels:
              k8s-app: kube-dns
      ports:
        - protocol: UDP
          port: 53
        - protocol: TCP
          port: 53
---
apiVersion: policy/v1
kind: PodDisruptionBudget
metadata:
  name: ecommerce-pdb
  namespace: order-system             # [LINK D]
spec:
  minAvailable: 1                     # Safe for 2-replica node drains
  selector:
    matchLabels:
      app: ecommerce                  # [LINK C] Matches ecommerce Deployment
```

### The Complete 4 File-Connection Chains Map

```text
[Namespace: order-system]
   |
   +--[1] Traffic: Deployment(ecommerce, app=ecommerce, port 8080)
   |                 |-- Service(ecommerce-svc: 80 -> 8080)
   |                 |-- HPA(ecommerce-hpa -> Deployment/ecommerce)
   |                 |-- PDB(ecommerce-pdb -> minAvailable: 1)
   |                 +-- NetPol(ecommerce-to-dbs) -> customer-db:5432 + kube-dns:53
   |
   +--[2] Config/Secret: ConfigMaps / Secrets read by order-system Pods
   |
   +--[3] Storage: StorageClass(fast-ssd) <-- PVC(inventory-db-pvc)
   |
   +--[4] Identity: SA(ecommerce-sa) <-- RoleBinding <-- Role(ecommerce-config-reader)
                     +--> mounted in Deployment(ecommerce)
```

---

## Section E: "Review the AI's Code" Audit Challenge

For your final graduation audit, an AI assistant generated `labs/day-30/ai-audit-broken/final-boss-ai-pr.yaml`. Spot **3 classic production traps** before applying it.

```yaml
apiVersion: v1
kind: Service
metadata:
  name: ecommerce-svc
  namespace: order-system
spec:
  selector:
    app: ecommerce-web
  ports:
    - port: 80
      targetPort: 8080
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
apiVersion: policy/v1
kind: PodDisruptionBudget
metadata:
  name: ecommerce-pdb
  namespace: order-system
spec:
  minAvailable: "100%"
  selector:
    matchLabels:
      app: ecommerce
```

### Audit Answer Key

1. **Label selector mismatch (`app: ecommerce-web` vs `app: ecommerce`):** `ecommerce-svc` will have zero `EndpointSlices` (`<none>`), dropping 100% of shopper traffic.
2. **Wrong `scaleTargetRef.name` (`ecommerce-api` vs `ecommerce`):** The HPA targets a non-existent Deployment, so `ecommerce` never autoscales under load.
3. **`minAvailable: "100%"` on PDB:** Requiring 100% of Pods to stay available blocks `kubectl drain` from evicting any Pod—node maintenance hangs indefinitely. Use `minAvailable: 1` (or `maxUnavailable: 1`).

---

## Section F: CKA Exam Speed & Inspection Toolkit

Your 60-second exam-start setup and top daily commands:

```bash
# Paste at the start of the exam
alias k=kubectl
export do="--dry-run=client -o yaml"
export now="--force --grace-period=0"
source <(kubectl completion bash) && complete -o default -F __start_kubectl k

# Top 4 daily verification one-liners
k get nodes -o wide
k get pods -n order-system -o wide
k get events -n order-system --sort-by=.lastTimestamp
k auth can-i --list --as=system:serviceaccount:order-system:ecommerce-sa -n order-system
```

---

## Section G: End-of-Day CKA Practice Exam Questions (2 Tasks)

Complete both graduation verification tasks in `order-system` before sitting the real CKA exam.

### Task 1: Golden Stack Deployment & Readiness Check (Target: 4 Minutes)
- **Namespace:** `order-system`
- Apply all manifests in `labs/day-30/working/`.
- Verify `deploy/ecommerce` (`2/2` Ready), `svc/ecommerce-svc` (2 endpoints), `hpa/ecommerce-hpa`, and `pdb/ecommerce-pdb`.

### Task 2: Final RBAC & Resilience Audit (Target: 3 Minutes)
- **Namespace:** `order-system`
- Save `kubectl auth can-i list configmaps` for `ecommerce-sa` to `/tmp/final-rbac-check.txt`.
- Export all `NetworkPolicy` and `PodDisruptionBudget` names in `order-system` to `/tmp/final-resilience-check.txt`.

---

### Solution & Verification

<div class="callout-solution">
<strong>Task 1 Solution & Verification:</strong>

```bash
kubectl apply -f labs/day-30/working/
kubectl rollout status deploy/ecommerce -n order-system --timeout=60s
kubectl get deploy,svc,endpointslices,hpa,pdb,netpol -n order-system
```

*Tip: On exam day, run a single comma-separated `kubectl get` to verify every object in a namespace before moving to the next question.*
</div>

<div class="callout-solution">
<strong>Task 2 Solution & Verification:</strong>

```bash
kubectl auth can-i list configmaps \
  --as=system:serviceaccount:order-system:ecommerce-sa \
  -n order-system > /tmp/final-rbac-check.txt
kubectl get netpol,pdb -n order-system -o name > /tmp/final-resilience-check.txt
cat /tmp/final-rbac-check.txt /tmp/final-resilience-check.txt
```

*Tip: Never skip the final `auth can-i` check—it catches namespace typos and missing API groups immediately.*
</div>

> **Practice Live in CK-X:** Launch `http://localhost:30080/` → run **`cka-003`** and **`cka-004`** end-to-end under the 120-minute timer (target **85%+** before exam day).
