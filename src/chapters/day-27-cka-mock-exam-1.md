# Day 27: Full-Length CKA Mock Exam #1 (17 Timed Scenarios) + Grading Rubric & Walkthrough

**CKA Exam Domain:** All 5 Domains — Cluster Architecture (25%), Workloads & Scheduling (15%), Services & Networking (20%), Storage (10%), Troubleshooting (30%)  
**Online Order System Focus:** End-to-end 17-scenario timed mock exam inside `order-system` covering `ecommerce`, `customer-db`, `cybercheck`, `shipping`, `inventory-db`, `fast-ssd`, Gateway/HTTPRoute, NetworkPolicies, RBAC, PDB, HPA, and cluster control-plane tasks.

---

## Section A: Before You Read — Plain-English Keywords

Before you start the 120-minute timer, let us make sure every exam-day term is crystal clear in plain English.

| Keyword | Plain-English Meaning |
|---|---|
| **Passing Score (66%)** | You need 66 out of 100 points to pass the CKA exam. You do not need perfection; you need smart time management. |
| **Question Weight (%)** | Each of the 17 tasks carries a point weight (typically 4% to 8%). High-weight tasks (`etcd`, troubleshooting) deserve extra care. |
| **Context Switching (`use-context`)** | The CKA exam runs multiple clusters. Every question tells you which cluster context to use—run `kubectl config use-context <name>` first, every single time. |
| **Imperative Command** | Creating YAML fast using `kubectl create` or `kubectl expose` with `--dry-run=client -o yaml > file.yaml` instead of typing YAML from scratch. |
| **Triage (Flag & Skip)** | If a troubleshooting question takes more than 7 minutes with no clear lead, flag it in the exam UI, move on to easy points, and come back at the end. |
| **Control Plane Node** | The brain of the cluster running `kube-apiserver`, `etcd`, `kube-scheduler`, and `kube-controller-manager` (usually as static Pods in `/etc/kubernetes/manifests/`). |
| **Static Pod** | A Pod managed directly by `kubelet` on a specific node from a YAML file in `/etc/kubernetes/manifests/`. Editing the file restarts the Pod automatically. |
| **PDB (PodDisruptionBudget)** | A safety rule that tells `kubectl drain` how many Pods must stay running during node maintenance so your app never goes completely offline. |
| **HPA (HorizontalPodAutoscaler)** | An autoscaler that adds or removes Pod replicas automatically when CPU or memory crosses a target percentage. |
| **Grading Rubric** | A checklist of exact cluster states (running Pods, correct labels, saved output files) that the automated exam grader checks after you submit. |

---

## Section B: The Big Picture & Everyday Analogy

Taking the CKA exam without a timed dress rehearsal is like running a marathon without ever practicing a 20-mile run. You might know how every muscle works, yet still hit a wall at minute 90 because you spent 25 minutes fighting one stubborn Pod.

Think of Mock Exam #1 as **a flight simulator check-ride before your pilot license**:

1. **17 scenarios in 120 minutes equals ~7 minutes per task.** Easy 4% tasks (creating a RoleBinding or HPA) should take 2–3 minutes. That banks extra minutes for 8% tasks like `etcd` restore or fixing a broken `kube-apiserver`.
2. **Never stay stuck in one cockpit warning.** If `cybercheck` is still `CrashLoopBackOff` after 6 minutes and you have not checked `kubectl describe` or `kubectl logs`, stop guessing. Flag it, collect the 15 points waiting on Questions 12–17, and return with a clear head.
3. **Verify every single requirement.** The CKA grader does not give partial credit for "almost right." If a question asks you to write Pod names to `/tmp/pods.txt`, verify `cat /tmp/pods.txt` before moving on.

---

## Section C: Deep-Dive Textbook Walkthrough

Set a timer for **120 minutes**. Assume your default namespace is `default` unless the task specifies `order-system`. Always switch to the stated context first (in a single-cluster practice lab, use your active context).

### Full-Length CKA Mock Exam #1 (17 Timed Scenarios)

#### Scenario 1 — RBAC Least-Privilege Access (Weight: 4% | Target: 4 min)
- **Context:** `k8s-order-prod`
- **Task:** Create a `ServiceAccount` named `order-auditor` in namespace `order-system`. Create a `Role` named `order-pod-reader` in `order-system` that allows `get`, `list`, and `watch` on `pods` and `pods/log`. Bind them using a `RoleBinding` named `order-auditor-binding`.

#### Scenario 2 — `etcd` Snapshot Backup & Verification (Weight: 8% | Target: 8 min)
- **Context:** `k8s-order-prod`
- **Task:** Take a live snapshot of `etcd` running on the control plane at `https://127.0.0.1:2379` using the CA cert `/etc/kubernetes/pki/etcd/ca.crt`, cert `/etc/kubernetes/pki/etcd/server.crt`, and key `/etc/kubernetes/pki/etcd/server.key`. Save the snapshot to `/opt/etcd-backup-day27.db` and verify its status.

#### Scenario 3 — `kubeadm` Worker Node Upgrade & Safe Drain with PDB (Weight: 5% | Target: 6 min)
- **Context:** `k8s-order-prod` (Control plane + SSH to `worker-2`)
- **Task:** Safely drain `worker-2` (`--ignore-daemonsets --delete-emptydir-data`) while respecting `PodDisruptionBudget` `ecommerce-pdb` (`policy/v1`) in `order-system` (do not use `--disable-eviction`). On `worker-2`, upgrade `kubeadm`, `kubelet`, and `kubectl` from `v1.31.0` to `v1.31.1`, run `sudo kubeadm upgrade node`, restart `kubelet`, and uncordon `worker-2`.

#### Scenario 4 — Rolling Update & Rollback Verification (Weight: 5% | Target: 5 min)
- **Context:** `k8s-order-prod`
- **Task:** In namespace `order-system`, update the `ecommerce` Deployment image from `nginx:1.25` to `nginx:1.27` and record the change cause via the `kubernetes.io/change-cause` annotation. Verify the rollout succeeds, then roll back `ecommerce` to revision 1.

#### Scenario 5 — Pod Scheduling with `nodeSelector` & Toleration (Weight: 5% | Target: 5 min)
- **Context:** `k8s-order-prod`
- **Task:** Node `worker-1` has label `disk=ssd` and taint `pci=true:NoSchedule`. Create a Pod named `cybercheck-pci` in `order-system` using image `busybox:1.36` (`sleep 3600`) that schedules onto `worker-1` by matching both the label and the taint.

#### Scenario 6 — Multi-Container Sidecar Logging Pod (Weight: 6% | Target: 6 min)
- **Context:** `k8s-order-prod`
- **Task:** Create a Pod named `order-logger` in `order-system` with two containers sharing an `emptyDir` volume mounted at `/var/log/orders`:
  1. `app` (`busybox:1.36`): writes `order-processed` every 5 seconds to `/var/log/orders/app.log`.
  2. `sidecar` (`busybox:1.36`): runs `tail -n+1 -F /var/log/orders/app.log`.

#### Scenario 7 — HorizontalPodAutoscaler (HPA `autoscaling/v2`) (Weight: 4% | Target: 4 min)
- **Context:** `k8s-order-prod`
- **Task:** Create an HPA (`autoscaling/v2`) named `ecommerce-hpa` in `order-system` targeting Deployment `ecommerce` with `--min=2`, `--max=6`, and `--cpu-percent=70`.

#### Scenario 8 — StorageClass, PVC Binding & Volume Expansion (Weight: 6% | Target: 6 min)
- **Context:** `k8s-order-prod`
- **Task:** Create a `StorageClass` named `fast-ssd` with provisioner `kubernetes.io/no-provisioner` and `volumeBindingMode: WaitForFirstConsumer`, plus a `PersistentVolumeClaim` named `inventory-db-pvc` in `order-system` requesting `5Gi` (`ReadWriteOnce`, `storageClassName: fast-ssd`). Then expand the existing dynamically provisioned PVC `customer-db-pvc` in `order-system` (whose CSI `StorageClass` sets `allowVolumeExpansion: true`) from `5Gi` to `10Gi`.

#### Scenario 9 — Helm Release Install & ConfigMap/Secret Wiring (Weight: 5% | Target: 5 min)
- **Context:** `k8s-order-prod`
- **Task:** In namespace `order-system`, install the local Helm chart at `/opt/charts/shipping-worker` as release `shipping-worker`, overriding `--set replicaCount=2` and `--set config.carrier=fastship`. Also create a `Secret` named `cc-api-secret` (`API_KEY=demo-key-991`) in `order-system` and verify `helm list -n order-system` shows status `deployed`.

#### Scenario 10 — Gateway API & HTTPRoute (`gateway.networking.k8s.io/v1`) (Weight: 7% | Target: 7 min)
- **Context:** `k8s-order-prod`
- **Task:** In `order-system`, create a `Gateway` (`gateway.networking.k8s.io/v1`) named `order-gateway` (`gatewayClassName: nginx`) listening on HTTP port `80`. Create an `HTTPRoute` named `order-httproute` attached to `order-gateway` that routes path prefix `/api/orders` to Service `ecommerce-svc` on port `8080`.

#### Scenario 11 — NetworkPolicy Traffic Restriction (Weight: 7% | Target: 7 min)
- **Context:** `k8s-order-prod`
- **Task:** Create a `NetworkPolicy` named `allow-ecommerce-to-customer-db` in `order-system`. It must apply to Pods labeled `app: customer-db` and allow incoming TCP traffic on port `5432` **only** from Pods in `order-system` labeled `app: ecommerce`.

#### Scenario 12 — Service & CoreDNS Debugging (Weight: 6% | Target: 6 min)
- **Context:** `k8s-order-prod`
- **Task:** Service `cybercheck-svc` in `order-system` has zero endpoints (`<none>`). Diagnose and fix the selector or port mismatch so `ecommerce` Pods can reach `cybercheck-svc:8080`. Verify DNS resolution from a temporary Pod.

#### Scenario 13 — Control Plane Troubleshooting (`kube-apiserver`) (Weight: 8% | Target: 9 min)
- **Context:** `k8s-order-prod` (SSH to `controlplane`)
- **Task:** `kubectl` commands fail with `connection refused` on port `6443`. Inspect `/etc/kubernetes/manifests/kube-apiserver.yaml` on `controlplane`, fix the misconfigured `--etcd-servers` port (`2389` -> `2379`), and confirm the API server recovers.

#### Scenario 14 — Worker Node Troubleshooting (`kubelet`) (Weight: 7% | Target: 8 min)
- **Context:** `k8s-order-prod` (SSH to `worker-3`)
- **Task:** Node `worker-3` reports `NotReady`. SSH into `worker-3`, inspect `kubelet` status and logs, fix the stopped/misconfigured `kubelet` service, and confirm `worker-3` returns to `Ready`.

#### Scenario 15 — Troubleshooting Pending Pod (PVC Mismatch) (Weight: 6% | Target: 6 min)
- **Context:** `k8s-order-prod`
- **Task:** Pod `inventory-db-0` in `order-system` is stuck in `Pending`. Inspect its events, identify why its PVC cannot bind (wrong `storageClassName: fast-ssdd`), fix it so the PVC binds, and verify `inventory-db-0` reaches `Running`.

#### Scenario 16 — Troubleshooting `CrashLoopBackOff` (Missing Secret Key) (Weight: 6% | Target: 6 min)
- **Context:** `k8s-order-prod`
- **Task:** Pod `cybercheck` in `order-system` is in `CreateContainerConfigError` or `CrashLoopBackOff`. Inspect `kubectl describe pod cybercheck -n order-system`, add the missing `CC_API_KEY` key to `cc-api-secret`, and verify `cybercheck` is `Running`.

#### Scenario 17 — Cluster Inspection & JSONPath Output (Weight: 5% | Target: 4 min)
- **Context:** `k8s-order-prod`
- **Task:** List all Pods in `order-system` sorted by `.metadata.creationTimestamp` and write their names (one per line, no header) to `/tmp/order-pods-sorted.txt`. Also write the `InternalIP` of all nodes to `/tmp/node-ips.txt`.

---

### Grading Rubric (100 Points Total — Pass >= 66)

| Scenario | Domain | Weight | Key Grader Check |
|---|---|---|---|
| 1. RBAC `order-auditor` | Cluster Arch (25%) | 4% | `kubectl auth can-i list pods/log --as=system:serviceaccount:order-system:order-auditor -n order-system` returns `yes` |
| 2. `etcd` Snapshot | Cluster Arch (25%) | 8% | `/opt/etcd-backup-day27.db` exists and passes `etcdutl snapshot status` |
| 3. `kubeadm` Upgrade + PDB | Cluster Arch (25%) | 5% | `worker-2` upgraded to `v1.31.1`, `Ready`; `ecommerce-pdb` respected |
| 4. Rolling Update & Rollback | Workloads (15%) | 5% | `ecommerce` image back on `nginx:1.25`, revision 3 active |
| 5. `nodeSelector` & Toleration | Workloads (15%) | 5% | `cybercheck-pci` is `Running` on `worker-1` |
| 6. Sidecar Pod | Workloads (15%) | 6% | `order-logger` shows `2/2 Running`; `sidecar` logs `order-processed` |
| 7. HPA `ecommerce-hpa` | Workloads (15%) | 4% | `kubectl get hpa ecommerce-hpa -n order-system` shows min=2, max=6, target 70% |
| 8. `fast-ssd` & PVC Resize | Storage (10%) | 6% | `fast-ssd` created; `inventory-db-pvc` 5Gi; `customer-db-pvc` resized to `10Gi` |
| 9. Helm & Secret Wiring | Cluster Arch (25%) | 5% | `helm list -n order-system` shows `shipping-worker` deployed; `cc-api-secret` exists |
| 10. Gateway & HTTPRoute | Networking (20%) | 7% | `order-httproute` attaches to `order-gateway` and routes `/api/orders` |
| 11. NetworkPolicy | Networking (20%) | 7% | `customer-db` ingress allows port `5432` only from `app: ecommerce` |
| 12. Service & CoreDNS | Networking (20%) | 6% | `cybercheck-svc` has non-empty `EndpointSlice` and resolves via DNS |
| 13. `kube-apiserver` Fix | Troubleshooting (30%) | 8% | `kubectl get nodes` succeeds; `kube-apiserver` Pod is `Running` |
| 14. `kubelet` Fix | Troubleshooting (30%) | 7% | `worker-3` status is `Ready` |
| 15. Pending PVC Fix | Troubleshooting (30%) | 6% | `inventory-db-0` is `Running` and PVC is `Bound` |
| 16. `CrashLoopBackOff` Fix | Troubleshooting (30%) | 6% | `cybercheck` is `Running` with `CC_API_KEY` present |
| 17. JSONPath & Sorting | Cluster Arch (25%) | 5% | Both `/tmp/order-pods-sorted.txt` and `/tmp/node-ips.txt` match live cluster |

---

### Full Command-by-Command Walkthrough (Scenarios 1–17)

```bash
# Scenario 1: RBAC
kubectl create sa order-auditor -n order-system
kubectl create role order-pod-reader -n order-system \
  --verb=get,list,watch --resource=pods,pods/log
kubectl create rolebinding order-auditor-binding -n order-system \
  --role=order-pod-reader --serviceaccount=order-system:order-auditor

# Scenario 2: etcd Snapshot
ETCDCTL_API=3 etcdctl snapshot save /opt/etcd-backup-day27.db \
  --endpoints=https://127.0.0.1:2379 \
  --cacert=/etc/kubernetes/pki/etcd/ca.crt \
  --cert=/etc/kubernetes/pki/etcd/server.crt \
  --key=/etc/kubernetes/pki/etcd/server.key
etcdutl snapshot status /opt/etcd-backup-day27.db --write-out=table

# Scenario 3: Drain worker-2 (respecting PDB), upgrade via kubeadm, uncordon
kubectl drain worker-2 --ignore-daemonsets --delete-emptydir-data
# On worker-2:
sudo apt-mark unhold kubeadm kubelet kubectl
sudo apt-get update && sudo apt-get install -y kubeadm=1.31.1-*
sudo kubeadm upgrade node
sudo apt-get install -y kubelet=1.31.1-* kubectl=1.31.1-*
sudo apt-mark hold kubeadm kubelet kubectl
sudo systemctl daemon-reload && sudo systemctl restart kubelet
# Back on controlplane:
kubectl uncordon worker-2

# Scenario 4: Rolling Update & Rollback
kubectl set image deploy/ecommerce nginx=nginx:1.27 -n order-system
kubectl annotate deploy/ecommerce -n order-system \
  kubernetes.io/change-cause="Update to 1.27"
kubectl rollout status deploy/ecommerce -n order-system
kubectl rollout undo deploy/ecommerce -n order-system --to-revision=1

# Scenario 5: nodeSelector & Toleration
kubectl run cybercheck-pci -n order-system --image=busybox:1.36 \
  --dry-run=client -o yaml -- sleep 3600 > /tmp/s5.yaml
# Add nodeSelector {disk: ssd} and toleration {key: pci, value: "true", NoSchedule}
kubectl apply -f /tmp/s5.yaml

# Scenario 6: Sidecar Logging Pod
cat <<'EOF' | kubectl apply -f -
apiVersion: v1
kind: Pod
metadata:
  name: order-logger
  namespace: order-system
spec:
  volumes:
    - name: logs
      emptyDir: {}
  containers:
    - name: app
      image: busybox:1.36
      command:
        - sh
        - -c
        - "while true; do echo order-processed >> /var/log/orders/app.log; sleep 5; done"
      volumeMounts:
        - name: logs
          mountPath: /var/log/orders
    - name: sidecar
      image: busybox:1.36
      command: ["sh", "-c", "tail -n+1 -F /var/log/orders/app.log"]
      volumeMounts:
        - name: logs
          mountPath: /var/log/orders
EOF

# Scenario 7: HPA (autoscaling/v2)
kubectl autoscale deploy ecommerce -n order-system --name=ecommerce-hpa \
  --min=2 --max=6 --cpu-percent=70

# Scenario 8: StorageClass, PVC Binding & PVC Volume Expansion
kubectl apply -f labs/day-27/working/01-fast-ssd-pvc.yaml
kubectl patch pvc customer-db-pvc -n order-system \
  -p '{"spec":{"resources":{"requests":{"storage":"10Gi"}}}}'

# Scenario 9: Helm Release Install & Secret Wiring
kubectl create secret generic cc-api-secret -n order-system \
  --from-literal=API_KEY=demo-key-991
helm upgrade --install shipping-worker /opt/charts/shipping-worker \
  -n order-system --set replicaCount=2 --set config.carrier=fastship
helm list -n order-system

# Scenario 10: Gateway & HTTPRoute (gateway.networking.k8s.io/v1)
cat <<'EOF' | kubectl apply -f -
apiVersion: gateway.networking.k8s.io/v1
kind: Gateway
metadata:
  name: order-gateway
  namespace: order-system
spec:
  gatewayClassName: nginx
  listeners:
    - name: http
      protocol: HTTP
      port: 80
---
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: order-httproute
  namespace: order-system
spec:
  parentRefs:
    - name: order-gateway
  rules:
    - matches:
        - path:
            type: PathPrefix
            value: /api/orders
      backendRefs:
        - name: ecommerce-svc
          port: 8080
EOF

# Scenario 11: NetworkPolicy
kubectl apply -f labs/day-27/working/03-customer-db-netpol-pdb.yaml

# Scenario 12: Fix cybercheck-svc
kubectl get endpointslices -n order-system -l kubernetes.io/service-name=cybercheck-svc
kubectl get pods -n order-system --show-labels
kubectl patch svc cybercheck-svc -n order-system \
  -p '{"spec":{"selector":{"app":"cybercheck"}}}'
kubectl run dns-test --rm -it --image=busybox:1.36 -n order-system --restart=Never -- \
  nslookup cybercheck-svc.order-system.svc.cluster.local

# Scenario 13: Fix kube-apiserver (on controlplane)
# Edit /etc/kubernetes/manifests/kube-apiserver.yaml:
# change --etcd-servers=https://127.0.0.1:2389 -> https://127.0.0.1:2379
# Wait ~30s, then: kubectl get nodes

# Scenario 14: Fix kubelet (on worker-3)
sudo systemctl status kubelet
sudo journalctl -u kubelet -n 50 --no-pager
sudo systemctl enable --now kubelet

# Scenario 15: Fix Pending PVC
kubectl describe pod inventory-db-0 -n order-system
# Recreate PVC with storageClassName: fast-ssd (PVCs are immutable)

# Scenario 16: Fix CrashLoopBackOff
kubectl describe pod cybercheck -n order-system
kubectl patch secret cc-api-secret -n order-system \
  -p '{"stringData":{"CC_API_KEY":"live-key-123"}}'
kubectl delete pod cybercheck -n order-system

# Scenario 17: JSONPath & Sorting
kubectl get pods -n order-system --sort-by=.metadata.creationTimestamp \
  -o custom-columns=NAME:.metadata.name --no-headers > /tmp/order-pods-sorted.txt
JP='{range .items[*]}{.status.addresses[?(@.type=="InternalIP")].address}{"\n"}{end}'
kubectl get nodes -o jsonpath="$JP" > /tmp/node-ips.txt
```

<div class="callout-interview">
<strong>Hire-Ready Interview Signal:</strong> If an interviewer asks <em>"How do you handle a 2-hour incident or CKA exam where multiple things are broken?"</em>, explain your triage rule: solve fast deterministic wins first (RBAC, HPA, ConfigMaps), isolate cluster-wide blockers next (<code>kube-apiserver</code>, <code>kubelet</code>, CoreDNS), and always verify state with <code>kubectl get</code> or <code>kubectl auth can-i</code> rather than assuming a command worked.
</div>

---

## Section D: Multi-File Code Walkthrough & Connection Map

Inspect the four core manifests in `labs/day-27/working/` that power Scenarios 1, 7, 8, and 11 inside `order-system`.

### File 1: `00-order-system-rbac.yaml`
```yaml
apiVersion: v1
kind: ServiceAccount
metadata:
  name: order-auditor                 # [LINK A] Bound by RoleBinding below
  namespace: order-system             # [LINK D]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata:
  name: order-pod-reader              # [LINK A] Referenced by RoleBinding
  namespace: order-system             # [LINK D]
rules:
  - apiGroups: [""]
    resources: ["pods", "pods/log"]
    verbs: ["get", "list", "watch"]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: RoleBinding
metadata:
  name: order-auditor-binding
  namespace: order-system             # [LINK D]
subjects:
  - kind: ServiceAccount
    name: order-auditor               # [LINK A] Matches ServiceAccount
    namespace: order-system
roleRef:
  apiGroup: rbac.authorization.k8s.io
  kind: Role
  name: order-pod-reader              # [LINK A] Matches Role
```

### File 2: `01-fast-ssd-pvc.yaml`
```yaml
apiVersion: storage.k8s.io/v1
kind: StorageClass
metadata:
  name: fast-ssd                      # [LINK B] Referenced by PVC below
provisioner: kubernetes.io/no-provisioner
volumeBindingMode: WaitForFirstConsumer
---
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: inventory-db-pvc              # [LINK B] Mounted by inventory-db Pod
  namespace: order-system             # [LINK D]
spec:
  accessModes:
    - ReadWriteOnce
  storageClassName: fast-ssd          # [LINK B] Must match StorageClass name
  resources:
    requests:
      storage: 5Gi
```

### File 3: `02-ecommerce-deploy-hpa.yaml`
```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: ecommerce                     # [LINK C] Targeted by HPA & NetPol
  namespace: order-system             # [LINK D]
spec:
  replicas: 2
  selector:
    matchLabels:
      app: ecommerce                  # [LINK C] Matches template labels
  template:
    metadata:
      labels:
        app: ecommerce                # [LINK C] Matched by NetworkPolicy
    spec:
      containers:
        - name: nginx
          image: nginx:1.25
          ports:
            - containerPort: 8080
          resources:
            requests:
              cpu: 100m               # Required for HPA CPU % calculation
              memory: 128Mi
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
    name: ecommerce                   # [LINK C] Must match Deployment name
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

### File 4: `03-customer-db-netpol-pdb.yaml`
```yaml
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: allow-ecommerce-to-customer-db
  namespace: order-system             # [LINK D]
spec:
  podSelector:
    matchLabels:
      app: customer-db                # [LINK C] Protects customer-db Pods
  policyTypes:
    - Ingress
  ingress:
    - from:
        - podSelector:
            matchLabels:
              app: ecommerce          # [LINK C] Allows ecommerce Pods only
      ports:
        - protocol: TCP
          port: 5432
---
apiVersion: policy/v1
kind: PodDisruptionBudget
metadata:
  name: ecommerce-pdb
  namespace: order-system             # [LINK D]
spec:
  minAvailable: 1                     # Protects ecommerce during kubectl drain
  selector:
    matchLabels:
      app: ecommerce                  # [LINK C] Matches ecommerce Deployment
```

### The 4 File-Connection Chains Map

```text
[Namespace: order-system] [LINK D]
   |
   +--[LINK A]--> 00-order-system-rbac.yaml
   |                 SA(order-auditor) <-- RoleBinding <-- Role(order-pod-reader)
   |
   +--[LINK B]--> 01-fast-ssd-pvc.yaml
   |                 StorageClass(fast-ssd) <-- PVC(inventory-db-pvc)
   |
   +--[LINK C]--> 02-ecommerce-deploy-hpa.yaml & 03-customer-db-netpol-pdb.yaml
                     Deployment(ecommerce) <-- HPA(ecommerce-hpa)
                        |                  <-- PDB(ecommerce-pdb)
                        v [app: ecommerce]
                     NetPol(allow-ecommerce-to-customer-db) --> [customer-db:5432]
```

---

## Section E: "Review the AI's Code" Audit Challenge

An AI assistant generated `labs/day-27/ai-audit-broken/mock-exam-1-ai-pr.yaml` to set up the `order-auditor` RoleBinding, `inventory-db-pvc`, and `allow-ecommerce-to-customer-db` NetworkPolicy. Find **3 subtle production bugs** before applying it.

```yaml
apiVersion: rbac.authorization.k8s.io/v1
kind: RoleBinding
metadata:
  name: order-auditor-binding
  namespace: order-system
subjects:
  - kind: ServiceAccount
    name: order-auditor-sa            # BUG 1? Check ServiceAccount name!
    namespace: order-system
roleRef:
  apiGroup: rbac.authorization.k8s.io
  kind: Role
  name: order-pod-reader
---
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: inventory-db-pvc
  namespace: order-system
spec:
  accessModes:
    - ReadWriteMany                   # BUG 2? Check local/block StorageClass mode!
  storageClassName: fast-ssd
  resources:
    requests:
      storage: 5Gi
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: allow-ecommerce-to-customer-db
  namespace: order-system
spec:
  podSelector:
    matchLabels:
      app: customer-db
  policyTypes:
    - Ingress
  ingress:
    - from:
        - podSelector:
            matchLabels:
              app: ecommerce
      ports:
        - protocol: TCP
          port: 5433                  # BUG 3? Check PostgreSQL port!
```

### Audit Answer Key

1. **Wrong `ServiceAccount` subject (`order-auditor-sa` vs `order-auditor`):** Kubernetes does not validate that a `ServiceAccount` exists when you create a `RoleBinding`. The binding silently points to a non-existent identity, so `order-auditor` gets `403 Forbidden`.
2. **Invalid `accessModes: [ReadWriteMany]`:** Block and local `fast-ssd` storage (`no-provisioner` or cloud SSDs) only supports `ReadWriteOnce` (`RWO`). Requesting `ReadWriteMany` leaves `inventory-db-pvc` stuck in `Pending` forever.
3. **Wrong PostgreSQL port (`5433` instead of `5432`):** PostgreSQL in `customer-db` listens on `5432`. Allowing only `5433` causes `ecommerce` database connections to time out silently.

---

## Section F: CKA Exam Speed & Inspection Toolkit

Run these 4 lines in the first 30 seconds of your CKA exam:

```bash
alias k=kubectl
export do="--dry-run=client -o yaml"
export now="--force --grace-period=0"
source <(kubectl completion bash) && complete -o default -F __start_kubectl k
```

Fastest verification commands during the exam:

```bash
# 1. Verify RBAC in 1 second
k auth can-i get pods/log -n order-system \
  --as=system:serviceaccount:order-system:order-auditor

# 2. Check all warning events across the cluster
k get events -A --field-selector type=Warning --sort-by=.lastTimestamp

# 3. Inspect any field without memorizing YAML indentation
k explain networkpolicy.spec.ingress.from
```

---

## Section G: End-of-Day CKA Practice Exam Questions (2 Tasks)

Complete both tasks in your practice cluster before checking the solutions.

### Task 1: Fast-Track Pod + PDB + HPA Setup (Target: 6 Minutes)
- **Context:** Namespace `order-system`.
- **Requirements:**
  1. Create a Deployment named `shipping` with `2` replicas using image `nginx:1.27`, containerPort `8080`, and CPU request `50m`.
  2. Create a `PodDisruptionBudget` named `shipping-pdb` with `minAvailable: 1` targeting `app=shipping`.
  3. Create an `HorizontalPodAutoscaler` named `shipping-hpa` targeting `shipping` (`--min=2`, `--max=5`, `--cpu-percent=80`).

### Task 2: RBAC & JSONPath Verification (Target: 5 Minutes)
- **Context:** Namespace `order-system`.
- **Requirements:**
  1. Create a `ServiceAccount` named `shipping-reader` in `order-system`.
  2. Create a `Role` named `shipping-deploy-viewer` allowing `get` and `list` on `deployments` (`apps` API group), and bind it to `shipping-reader` via `RoleBinding` `shipping-reader-bind`.
  3. Save the output of `kubectl auth can-i list deployments.apps --as=system:serviceaccount:order-system:shipping-reader -n order-system` to `/tmp/shipping-can-i.txt`.

---

### Solution & Verification

<div class="callout-solution">
<strong>Task 1 Solution & Verification:</strong>

```bash
kubectl create ns order-system --dry-run=client -o yaml | kubectl apply -f -

cat <<'EOF' | kubectl apply -f -
apiVersion: apps/v1
kind: Deployment
metadata:
  name: shipping
  namespace: order-system
spec:
  replicas: 2
  selector:
    matchLabels:
      app: shipping
  template:
    metadata:
      labels:
        app: shipping
    spec:
      containers:
        - name: shipping
          image: nginx:1.27
          ports:
            - containerPort: 8080
          resources:
            requests:
              cpu: 50m
EOF

kubectl create pdb shipping-pdb -n order-system --selector=app=shipping --min-available=1
kubectl autoscale deploy shipping -n order-system --name=shipping-hpa \
  --min=2 --max=5 --cpu-percent=80

# Verification
kubectl get deploy,pdb,hpa -n order-system
```
</div>

<div class="callout-solution">
<strong>Task 2 Solution & Verification:</strong>

```bash
kubectl create sa shipping-reader -n order-system
kubectl create role shipping-deploy-viewer -n order-system \
  --verb=get,list --resource=deployments.apps
kubectl create rolebinding shipping-reader-bind -n order-system \
  --role=shipping-deploy-viewer --serviceaccount=order-system:shipping-reader

kubectl auth can-i list deployments.apps \
  --as=system:serviceaccount:order-system:shipping-reader \
  -n order-system > /tmp/shipping-can-i.txt
cat /tmp/shipping-can-i.txt
# Expected: yes
```
</div>
