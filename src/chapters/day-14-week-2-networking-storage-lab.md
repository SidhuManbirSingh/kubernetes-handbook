# Day 14: Week 2 Networking & Storage Troubleshooting Lab

**CKA Exam Domain:** Troubleshooting (30%) + Services & Networking (20%) + Workloads & Scheduling (15%) + Storage (10%)  
**Online Order System Focus:** End-to-end Week 2 triage across `order-system`—tracing broken `StorageClass` (`fast-ssd`) and PVCs (`pg-data`, `inv-data`), scheduling/resource blocks (taints, `nodeAffinity`, `ResourceQuota`, `OOMKilled`, `HPA`), `EndpointSlice` mismatches (`ecommerce-svc` `:80` -> `8080`), Gateway API (`order-gw-class` -> `order-gateway` -> `order-httproute`), and Zero-Trust `NetworkPolicy` blocks (`cybercheck`, `shipping`, CoreDNS `:53`).

---

## Section A: Before You Read — Plain-English Keywords

Before we jump into our Week 2 troubleshooting lab, let us review every diagnostic term we will use in plain English.

| Keyword | Plain-English Meaning |
|---|---|
| **Troubleshooting Methodology** | A repeatable, step-by-step checklist (Storage & Scheduling -> Pods & Resources -> Services -> DNS/NetworkPolicy -> Gateway/Ingress) so you never guess randomly under exam pressure. |
| **Unbound PVC (`Pending`)** | A `PersistentVolumeClaim` (`pg-data` or `inv-data`) that has not been matched to a real `PersistentVolume` disk yet, freezing any database Pod that mounts it. |
| **Scheduling / Quota Block** | A Pod stuck `Pending` (or never created by its ReplicaSet) due to untolerated node taints, `nodeAffinity` mismatches, `Insufficient cpu`, or a missing `LimitRange` under a `ResourceQuota`. |
| **`StorageClass` (`fast-ssd`)** | The disk blueprint that tells Kubernetes which CSI storage driver to call when creating new volumes for `customer-db` and `inventory-db`. |
| **`WaitForFirstConsumer`** | A `StorageClass` binding mode that waits to create or bind a disk until a Pod using that PVC is scheduled onto a specific Worker Node. |
| **`EndpointSlice`** | The live address list attached to a `Service`. If it is empty (`<none>`), the `Service` selector does not match any `Ready` Pods. |
| **DNS Resolution (`kube-dns`)** | Converting a Service name like `customer-db` into its ClusterIP via CoreDNS (`kube-system` on `UDP/TCP :53`). |
| **Connection Refused vs. Timeout** | **Connection refused** means the packet reached the Pod, but nothing is listening on that port. **Timeout** almost always means a `NetworkPolicy` or firewall dropped the packet. |
| **Gateway `Programmed: False`** | A Gateway API status signal showing that `order-gateway` could not start its listener (often due to a missing `GatewayClass` or missing `order-tls-cert` Secret). |
| **Ephemeral Debug Check** | Running a short-lived command (`kubectl exec` or `kubectl run tmp --rm -it`) inside the cluster to test DNS (`nslookup`) or TCP ports (`nc -zv`) directly. |

---

## Section B: The Big Picture & Everyday Analogy

During Week 2, you learned how Kubernetes connects storage disks (`StorageClass`, `PV`, `PVC`) and moves network packets both **East-West** (`Service`, `CoreDNS`, `NetworkPolicy`) and **North-South** (`Ingress`, `TLS`, `Gateway API`). On the CKA exam, **Troubleshooting** is worth **30% of your entire score**—the single biggest domain!

Imagine you run a **modern e-commerce fulfillment warehouse**:

1. **The Loading Docks & Shelves (`StorageClass: fast-ssd`, `pg-data`, `inv-data`):** If the warehouse shelves are missing (`Pending` PVC), the database clerks (`customer-db`, `inventory-db`) never even clock in for work.
2. **The Internal Intercom (`Service` + `EndpointSlice` + `CoreDNS`):** If a clerk's desk phone is unplugged (`targetPort` mismatch) or the phone book (`CoreDNS`) is blocked, `shipping` cannot ask `inventory-db` whether an item is in stock.
3. **The Security Keycards (`NetworkPolicy`):** If security forgot to program `cybercheck`'s keycard for the phone room (`UDP/TCP :53`), `cybercheck` cannot even look up the number for the Credit Card Company API (`:443`).
4. **The Front Customer Entrance (`order-gateway`, `order-httproute`, `order-tls-cert`):** Even if the entire back office is healthy, a locked front door or wrong suite number (`port: 8080` instead of `80`) leaves every External Customer staring at an error page.

In this lab, you will practice diagnosing all four layers calmly and systematically inside `order-system`.

---

## Section C: Deep-Dive Textbook Walkthrough

When a user reports *"orders.example.com is down!"*, beginners immediately start deleting Pods and hoping Kubernetes magically fixes it. Senior engineers—and fast CKA test-takers—follow a **4-Layer Bottom-Up Triage Playbook**.

### Layer 1: Check Storage, Scheduling & Resources (`fast-ssd`, Taints, Quotas, `OOMKilled`)
Always start at the foundation:
```bash
kubectl get pods,pvc,hpa -n order-system -o wide
```
If a Deployment shows `0/2` replicas and **no Pods exist at all**, inspect the `ReplicaSet` (`kubectl describe rs -n order-system`) for `ResourceQuota` rejections (`must specify requests.cpu,requests.memory`).

If `customer-db`, `inventory-db`, or `ecommerce` is stuck in **`Pending`** or **`CrashLoopBackOff`**, run `kubectl describe pod <pod> -n order-system` and check `Last State` and `Events`:
- **`pod has unbound immediate PersistentVolumeClaims`:** Check `kubectl get pvc -n order-system` and `kubectl describe pvc pg-data -n order-system`.
  - Does `spec.storageClassName` match an existing `StorageClass` (`fast-ssd`)? A single typo like `fast-nvme` leaves the PVC `Pending` forever.
  - Does `spec.accessModes` match what the CSI driver supports (`ReadWriteOnce` vs `ReadWriteMany` on block storage)?
  - If `StorageClass` uses `volumeBindingMode: WaitForFirstConsumer`, remember that a `Pending` PVC is normal *until* a Pod actually mounts it and gets scheduled.
- **`0/3 nodes are available: untolerated taint / node(s) didn't match affinity / Insufficient cpu`:** Compare `kubectl get nodes --show-labels` and `kubectl describe node` Taints against the Pod's `tolerations`, `nodeSelector`, `nodeAffinity`, and `resources.requests`.
- **`OOMKilled` (`Exit Code: 137`):** The container hit its `limits.memory` ceiling. Check `kubectl top pod -n order-system` and raise `limits.memory` (or fix the leak).
- **`HPA` stuck on `<unknown>/70%`:** Verify the target Deployment defines `resources.requests.cpu` and `Metrics Server` is running.

### Layer 2: Check Services & EndpointSlices (`ecommerce-svc`, `customer-db-headless`, `inventory-db-headless`)
Once all Pods are `Running` and `1/1 Ready`, verify that every `Service` has found its backend Pods:
```bash
kubectl get svc,endpointslices -n order-system
```
- **Empty `EndpointSlice` (`<none>`):** Your `Service.spec.selector` does not match the Pod's `metadata.labels`, or the Pod is failing its `readinessProbe`.
- **Endpoints exist, but traffic gets `Connection refused`:** Compare the Service's `TargetPort` (`kubectl describe svc ecommerce-svc -n order-system`) against the Pod's actual listening port (`containerPort: 8080`). Remember our canonical rule: `ecommerce-svc` listens on **`80`** and forwards to **`targetPort: 8080`**.

### Layer 3: Check CoreDNS & Zero-Trust NetworkPolicies (`cybercheck`, `shipping`)
If `Connection timed out` happens between Pods (for example, `shipping` timing out on `customer-db-headless:5432` or `cybercheck` failing to reach `:443`), suspect a **NetworkPolicy** or **CoreDNS** block:
1. Test DNS first from inside the caller Pod:
   ```bash
   kubectl exec -n order-system deploy/cybercheck -- nslookup customer-db-headless
   ```
   If DNS times out, check `kubectl get netpol -n order-system`. Remember: <mark class="attn-highlight">any Egress NetworkPolicy isolates DNS unless UDP/TCP :53 is allowed</mark> to `kube-system` (`k8s-app: kube-dns`).
2. Test TCP port reachability:
   ```bash
   kubectl exec -n order-system deploy/shipping -- nc -zv -w 2 inventory-db-headless 5432
   ```
   If DNS works (`inventory-db-headless` resolves to a Pod IP) but `nc` times out, check **both** `shipping-egress` (caller) **and** `inventory-db-ingress` (receiver) for mismatched `podSelector` labels or wrong port numbers.

### Layer 4: Check North-South Entry (`order-gateway`, `order-httproute`, `order-ingress`)
Finally, inspect the front door for `orders.example.com`:
- Run `kubectl get gatewayclass,gateway,httproute -n order-system`.
- On `order-gateway`, verify `Accepted: True` and `Programmed: True`. If `ResolvedRefs: False`, check that Secret `order-tls-cert` exists in `order-system`.
- On `order-httproute`, verify `Accepted: True`, `ResolvedRefs: True`, and that `backendRefs[0].port` is the **Service port (`80`)**, not `8080`.

<div class="callout-interview">
<strong>Hire-Ready Interview Signal:</strong> If an interviewer asks <em>"Walk me through how you debug a 504 Gateway Timeout on <code>https://orders.example.com</code> in Kubernetes"</em>, give the 4-layer answer:

(1) Check Gateway/HTTPRoute <code>status.conditions</code> and TLS Secret <code>order-tls-cert</code>. (2) Verify <code>ecommerce-svc</code> <code>EndpointSlices</code> and <code>targetPort: 8080</code>.

(3) Test CoreDNS (<code>:53</code>) and <code>NetworkPolicy</code> Egress/Ingress rules between <code>ecommerce</code>, <code>cybercheck</code>, <code>shipping</code>, and the databases. (4) Confirm <code>customer-db</code> and <code>inventory-db</code> Pods are <code>Ready</code> and their PVCs (<code>pg-data</code>, <code>inv-data</code>) are <code>Bound</code>.
</div>

---

## Section D: Multi-File Code Walkthrough & Connection Map

Let us inspect the four clean reference manifests in `labs/day-14/working/` that tie together Week 2 Storage, Services, Gateway API, and NetworkPolicies for `order-system`.

### File 1: `00-storage-and-pvcs.yaml`
```yaml
apiVersion: storage.k8s.io/v1
kind: StorageClass
metadata:
  name: fast-ssd              # [LINK 1] Referenced by pg-data & inv-data
provisioner: kubernetes.io/no-provisioner
volumeBindingMode: WaitForFirstConsumer
---
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: pg-data               # [LINK 1] Mounted by customer-db Pod
  namespace: order-system
spec:
  accessModes:
    - ReadWriteOnce
  storageClassName: fast-ssd  # Must match StorageClass metadata.name
  resources:
    requests:
      storage: 5Gi
---
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: inv-data              # [LINK 1] Mounted by inventory-db Pod
  namespace: order-system
spec:
  accessModes:
    - ReadWriteOnce
  storageClassName: fast-ssd
  resources:
    requests:
      storage: 5Gi
```

### File 2: `01-db-services.yaml`
```yaml
apiVersion: v1
kind: Service
metadata:
  name: customer-db-headless  # [LINK 3] Called by cybercheck & shipping
  namespace: order-system
spec:
  clusterIP: None             # Headless DNS returns Pod IPs directly
  selector:
    app: customer-db          # Matches customer-db Pod label
  ports:
    - name: postgres
      port: 5432
      targetPort: 5432
---
apiVersion: v1
kind: Service
metadata:
  name: inventory-db-headless # [LINK 4] Called by shipping
  namespace: order-system
spec:
  clusterIP: None             # Headless DNS returns Pod IPs directly
  selector:
    app: inventory-db         # Matches inventory-db Pod label
  ports:
    - name: postgres
      port: 5432
      targetPort: 5432
```

### File 3: `02-ecommerce-svc.yaml`
```yaml
apiVersion: v1
kind: Service
metadata:
  name: ecommerce-svc         # [LINK 2] Target of order-httproute
  namespace: order-system
spec:
  type: ClusterIP
  selector:
    app: ecommerce            # Matches ecommerce Pod label
  ports:
    - name: http
      port: 80                # Gateway/HTTPRoute calls port 80
      targetPort: 8080        # ecommerce container listens on 8080
```

### File 4: `03-gateway-and-netpol.yaml`
```yaml
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: order-httproute
  namespace: order-system
spec:
  parentRefs:
    - name: order-gateway
      sectionName: https
  hostnames:
    - "orders.example.com"
  rules:
    - matches:
        - path:
            type: PathPrefix
            value: /
      backendRefs:
        - name: ecommerce-svc # [LINK 2] Matches 02-ecommerce-svc.yaml
          port: 80            # Must be Service port 80 (not 8080!)
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: shipping-egress
  namespace: order-system
spec:
  podSelector:
    matchLabels:
      app: shipping           # [LINK 4] Allows shipping -> DNS + both DBs
  policyTypes:
    - Egress
  egress:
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
    - to:
        - podSelector:
            matchLabels:
              app: customer-db
        - podSelector:
            matchLabels:
              app: inventory-db
      ports:
        - protocol: TCP
          port: 5432
```

### The 4 File-Connection Chains Map

Trace all four Week 2 chains across Storage, Gateway API, Services, and NetworkPolicies using our 4 File-Connection Chains:

```text
[1] Traffic (North-South Gateway & Zero-Trust Pod Flows):
  [External Customer :443] --> [Gateway: order-gateway + order-tls-cert]
                           --> [HTTPRoute: order-httproute]
                           --> [Service: ecommerce-svc :80] --> [Pod: ecommerce :8080]
  [Pod: app=cybercheck] --(UDP/TCP :53)--> [kube-system: kube-dns]
                        --(TCP :5432)----> [customer-db-headless :5432]
                        --(TCP :443)-----> [External Credit Card API]
  [Pod: app=shipping]   --(UDP/TCP :53)--> [kube-system: kube-dns]
                        --(TCP :5432)----> [customer-db-headless :5432]
                        --(TCP :5432)----> [inventory-db-headless :5432]

[2] Config/Secret (CoreDNS, TLS & External API Credentials):
  CoreDNS (:53) resolves customer-db-headless & inventory-db-headless;
  order-gateway uses Secret order-tls-cert; cybercheck uses Secret cc-api-creds.

[3] Storage (StorageClass -> PVC -> StatefulSet):
  [StorageClass: fast-ssd]
     <--- [PVC: pg-data]  <--- [Pod: customer-db  (/var/lib/postgresql/data)]
     <--- [PVC: inv-data] <--- [Pod: inventory-db (/var/lib/postgresql/data)]

[4] Identity (Namespace & Label Selectors):
  namespace: order-system + podSelector (ecommerce, cybercheck, shipping, DBs)
```

---

## Section E: "Review the AI's Code" Audit Challenge

An AI coding assistant generated a Week 2 recovery bundle (`labs/day-14/ai-audit-broken/week2-broken-stack.yaml`) combining a PVC, a Service, and a NetworkPolicy for `order-system`. **Find all 3 subtle production bugs before reading the Answer Key.**

```yaml
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: pg-data
  namespace: order-system
spec:
  accessModes:
    - ReadWriteOnce
  storageClassName: fast-nvme
  resources:
    requests:
      storage: 5Gi
---
apiVersion: v1
kind: Service
metadata:
  name: ecommerce-svc
  namespace: order-system
spec:
  type: ClusterIP
  selector:
    app: ecommerce
  ports:
    - name: http
      port: 80
      targetPort: 80
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: shipping-egress
  namespace: order-system
spec:
  podSelector:
    matchLabels:
      app: shipping
  policyTypes:
    - Egress
  egress:
    - to:
        - podSelector:
            matchLabels:
              app: customer-db
        - podSelector:
            matchLabels:
              app: inventory-db
      ports:
        - protocol: TCP
          port: 5432
```

### Audit Answer Key (3 Production Bugs Caught)

1. **Bug 1 — Non-Existent `storageClassName` (`fast-nvme` vs `fast-ssd`):**
   - **Where:** `pg-data` PVC requests `storageClassName: fast-nvme`, whereas the cluster's StorageClass is `fast-ssd`.
   - **Why it breaks production:** Kubernetes cannot provision a volume from a StorageClass that does not exist. `pg-data` stays `Pending` forever, and `customer-db` never starts.
   - **How to catch it fast:** Run `kubectl get sc` and `kubectl describe pvc pg-data -n order-system` to see `storageclass.storage.k8s.io "fast-nvme" not found`.

2. **Bug 2 — `ecommerce-svc` `targetPort` Mismatch (`80` vs `8080`):**
   - **Where:** `ecommerce-svc.spec.ports[0].targetPort` is `80`, but the `ecommerce` container listens on `8080`.
   - **Why it breaks production:** `EndpointSlice` looks healthy (because `app: ecommerce` matches!), yet every request from `order-gateway` fails with `502 Bad Gateway` or `Connection refused`.
   - **How to catch it fast:** Compare `kubectl describe svc ecommerce-svc -n order-system` (`TargetPort: 80/TCP`) against `kubectl get pod -l app=ecommerce -n order-system -o jsonpath='{.items[0].spec.containers[0].ports[0].containerPort}'` (`8080`).

3. **Bug 3 — `shipping-egress` Missing CoreDNS (`UDP/TCP :53`) Rule:**
   - **Where:** `shipping-egress` allows TCP `5432` to `customer-db` and `inventory-db`, but has no rule for `kube-dns` on port `53`.
   - **Why it breaks production:** As soon as `shipping-egress` is applied, `shipping` can no longer resolve `customer-db-headless` or `inventory-db-headless` hostnames via CoreDNS, causing every order shipment lookup to fail.
   - **How to catch it fast:** Run `kubectl exec -n order-system deploy/shipping -- nslookup inventory-db-headless` and observe the DNS timeout.

---

## Section F: CKA Exam Speed & Inspection Toolkit

Keep this unified Week 2 Networking & Storage troubleshooting matrix handy for fast triage.

| Symptom | First Command to Run | Most Likely Root Cause |
|---|---|---|
| DB Pod stuck `Pending` (storage) | `kubectl describe pvc pg-data -n order-system` | Wrong `storageClassName` (`fast-ssd`) or `accessModes` mismatch |
| Pod stuck `Pending` (scheduling) | `kubectl describe pod <pod> -n order-system` | Untolerated node taint, `nodeAffinity` label mismatch, or `Insufficient cpu` |
| Deployment `0/N`, zero Pods | `kubectl describe rs -n order-system` | `ResourceQuota` active with missing `requests`/`limits` and no `LimitRange` |
| Container `OOMKilled` (Exit 137) | `kubectl describe pod <pod> -n order-system` | Container exceeded `limits.memory`; raise limit or fix memory leak |
| `HPA` shows `<unknown>/70%` | `kubectl describe hpa ecommerce-hpa -n order-system` | Target Deployment missing `resources.requests.cpu` (or no Metrics Server) |
| Service returns `Connection refused` | `kubectl describe svc ecommerce-svc -n order-system` | `targetPort` (`80`) does not match `containerPort` (`8080`) |
| Service has `<none>` Endpoints | `kubectl get endpointslices -n order-system` | `Service.spec.selector` does not match Pod `labels` |
| Pod DNS lookup hangs | `kubectl exec -n order-system <pod> -- nslookup customer-db-headless` | `NetworkPolicy` Egress missing `UDP/TCP :53` to `kube-dns` |
| Pod TCP connection times out | `kubectl get netpol -n order-system` | Missing Egress on caller or missing Ingress on DB (`:5432`) |
| Gateway not `Programmed` | `kubectl describe gateway order-gateway -n order-system` | Wrong `gatewayClassName` (`order-gw-class`) or missing `order-tls-cert` |
| `HTTPRoute` returns 404 / 503 | `kubectl describe httproute order-httproute -n order-system` | Wrong `parentRefs`, hostname, or `backendRefs` port (`80` vs `8080`) |

---

## Section G: End-of-Day CKA Practice Exam Questions (2 Tasks)

Solve both troubleshooting tasks in `order-system` before checking the solutions.

### Task 1: Fix Broken Storage, Scheduling Label & Service Port Wiring (Target: 9 Minutes)
- **Context:** In `order-system`, `inventory-db` is stuck `Pending` because its PVC `inv-data` references `storageClassName: standard-hdd` instead of `fast-ssd`, `customer-db` is stuck `Pending` waiting for a node labeled `disk=ssd`, and `ecommerce-svc` forwards traffic to `targetPort: 80` instead of `8080`.
- **Requirements:**
  1. Recreate `inv-data` PVC in `order-system` using `storageClassName: fast-ssd` (`ReadWriteOnce`, `5Gi`)—remember <mark class="attn-highlight">spec.storageClassName is immutable on an existing PVC</mark>!
  2. Label a schedulable node in your cluster with `disk=ssd` so `customer-db`'s `nodeAffinity` (`disk In [ssd]`) can schedule.
  3. Patch `ecommerce-svc` in `order-system` so `targetPort` is `8080`.
  4. Verify `inv-data` uses `fast-ssd`, your node shows `disk=ssd`, and `ecommerce-svc` shows `TargetPort: 8080/TCP`.

### Task 2: Fix `order-httproute` Backend Port & Blocked `cybercheck` Zero-Trust Arrow (Target: 9 Minutes)
- **Context:** External HTTPS requests to `orders.example.com` fail with `503` because `order-httproute` points `backendRefs[0].port` to `8080` instead of `ecommerce-svc` port `80`. At the same time, `cybercheck` (`app: cybercheck`) in `order-system` cannot resolve `customer-db-headless` or reach the external Credit Card Company API (`:443`) because `cybercheck-egress` is missing CoreDNS (`:53`) and `customer-db-ingress` only allows `app: shipping`.
- **Requirements:**
  1. Update `order-httproute` in `order-system` so `backendRefs[0]` routes `orders.example.com` (`/`, `PathPrefix`) to `ecommerce-svc` on port `80` (attaching to `order-gateway`, `sectionName: https`).
  2. Update `cybercheck-egress` in `order-system` to allow `UDP` and `TCP` port `53` to `kube-system` Pods matching `k8s-app: kube-dns`, plus `TCP :5432` to `app: customer-db` and `TCP :443` to `0.0.0.0/0` (excluding `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`).
  3. Update `customer-db-ingress` in `order-system` so **both** `app: cybercheck` and `app: shipping` can reach `TCP :5432`.

---

### Solution & Verification

<div class="callout-solution">
<strong>Task 1 Solution & Verification:</strong>

```bash
# 1. Replace inv-data PVC (storageClassName is immutable, so delete & recreate)
kubectl delete pvc inv-data -n order-system --ignore-not-found
kubectl apply -f - <<EOF
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: inv-data
  namespace: order-system
spec:
  accessModes:
    - ReadWriteOnce
  storageClassName: fast-ssd
  resources:
    requests:
      storage: 5Gi
EOF

# 2. Label a Worker Node (excluding control-plane) with disk=ssd
NODE_NAME=$(kubectl get nodes \
  --selector='!node-role.kubernetes.io/control-plane' \
  --no-headers | awk 'NR==1{print $1}')
kubectl label node "$NODE_NAME" disk=ssd --overwrite

# 3. Patch ecommerce-svc targetPort from 80 to 8080
kubectl patch svc ecommerce-svc -n order-system --type='json' \
  -p='[{"op": "replace", "path": "/spec/ports/0/targetPort", "value": 8080}]'

# 4. Verify storage, node label, and Service wiring
kubectl get pvc inv-data -n order-system
kubectl get nodes -l disk=ssd
kubectl describe svc ecommerce-svc -n order-system
```
</div>

<div class="callout-solution">
<strong>Task 2 Solution & Verification:</strong>

```bash
# 1. Fix order-httproute backendRefs port (8080 -> 80) + Zero-Trust NetPols
kubectl apply -f - <<EOF
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: order-httproute
  namespace: order-system
spec:
  parentRefs:
    - name: order-gateway
      sectionName: https
  hostnames:
    - "orders.example.com"
  rules:
    - matches:
        - path:
            type: PathPrefix
            value: /
      backendRefs:
        - name: ecommerce-svc
          port: 80
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: cybercheck-egress
  namespace: order-system
spec:
  podSelector:
    matchLabels:
      app: cybercheck
  policyTypes:
    - Egress
  egress:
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
    - to:
        - podSelector:
            matchLabels:
              app: customer-db
      ports:
        - protocol: TCP
          port: 5432
    - to:
        - ipBlock:
            cidr: 0.0.0.0/0
            except:
              - 10.0.0.0/8
              - 172.16.0.0/12
              - 192.168.0.0/16
              - 169.254.0.0/16
      ports:
        - protocol: TCP
          port: 443
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: customer-db-ingress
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
              app: cybercheck
        - podSelector:
            matchLabels:
              app: shipping
      ports:
        - protocol: TCP
          port: 5432
EOF

# 2. Verify HTTPRoute and NetworkPolicies
kubectl describe httproute order-httproute -n order-system
kubectl describe netpol cybercheck-egress customer-db-ingress -n order-system
```
</div>
