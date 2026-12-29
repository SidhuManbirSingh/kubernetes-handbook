# Day 29: Full-Length CKA Mock Exam #2 (Hard Mode: Heavy Troubleshooting & Networking) + Walkthrough

**CKA Exam Domain:** Troubleshooting (30%), Services & Networking (20%), Cluster Architecture (25%), Workloads & Scheduling (15%), Storage (10%)  
**Online Order System Focus:** Hard-mode 17-scenario timed CKA exam simulating multi-layer outages across `order-system` (`Gateway/HTTPRoute`, `ecommerce`, `customer-db`, `cybercheck`, external Credit Card API, `shipping`, `inventory-db`, `fast-ssd`, RBAC, NetworkPolicies, PDB, HPA) plus control-plane and `etcd` recovery.

---

## Section A: Before You Read — Plain-English Keywords

Before you enter Hard Mode, review these troubleshooting and networking terms in plain English.

| Keyword | Plain-English Meaning |
|---|---|
| **4-Layer Diagnostic Ladder** | A fixed order for debugging any outage: **Node -> Pod -> Service/DNS -> NetworkPolicy/Gateway**, so you never guess blindly. |
| **Static Pod Manifest** | A YAML file in `/etc/kubernetes/manifests/` that `kubelet` runs directly for `kube-apiserver`, `kube-scheduler`, `kube-controller-manager`, and `etcd`. |
| **`etcd` Restore (`etcdutl`)** | Rebuilding the cluster's database from a `.db` snapshot file into a new `--data-dir` and pointing `etcd.yaml` to that new folder. |
| **Default-Deny NetworkPolicy** | A `NetworkPolicy` with `podSelector: {}` that blocks all ingress or egress in a namespace until explicit `allow` rules are added. |
| **EndpointSlice (`<none>`)** | The internal address list a `Service` uses to find healthy Pods. Empty endpoints mean either a label mismatch or failing `readinessProbe`. |
| **Gateway `Programmed` Status** | The condition on a Gateway API `Gateway` or `HTTPRoute` telling you whether the controller accepted your route and attached it to a listener. |
| **`WaitForFirstConsumer`** | A `StorageClass` mode that delays binding a `PersistentVolumeClaim` until a Pod using that PVC is actually scheduled onto a node. |
| **CSR (CertificateSigningRequest)** | A request for Kubernetes to sign a new user or node TLS certificate, which an admin must inspect and approve with `kubectl certificate approve`. |
| **`crictl` & `journalctl`** | Node-level Linux tools used when `kube-apiserver` is down and `kubectl` cannot connect (`crictl ps` lists containers; `journalctl -u kubelet` reads node logs). |

---

## Section B: The Big Picture & Everyday Analogy

Mock Exam #1 tested whether you know the commands. **Mock Exam #2 (Hard Mode)** tests whether you stay calm when half the cluster is on fire at the same time.

Think of Hard Mode like **being the on-call surgeon during a power outage in our Online Order System**:

1. **Symptoms lie; layers tell the truth.** A shopper says *"Checkout is broken!"* That could mean `kube-scheduler` crashed, CoreDNS is down, a `NetworkPolicy` blocked port `53`, or `HTTPRoute` has a typo. Checking layers in order (<mark class="attn-highlight">Node -> Pod -> Service/DNS -> Gateway/NetPol</mark>) finds the real root cause in 90 seconds.
2. **Never fix symptoms by deleting clues.** Before deleting a crashing Pod, always run `kubectl describe pod` and `kubectl logs --previous`. Those two commands usually hand you the exact error message on a silver platter.
3. **Timebox Hard Mode.** Give yourself **120 minutes** for all 17 scenarios. If a node-level bug takes more than 8 minutes, flag it, grab the easier 5%–6% tasks, and come back.

---

## Section C: Deep-Dive Textbook Walkthrough

Set your timer for **120 minutes**. Switch to the context specified in each scenario before running any commands.

### Full-Length CKA Mock Exam #2 — Hard Mode (17 Timed Scenarios)

#### Scenario 1 — Control Plane Crash: `kube-scheduler` (Weight: 7% | Target: 8 min)
- **Context:** `k8s-order-hard` (SSH to `controlplane`)
- **Task:** New Pods in `order-system` (such as `shipping-canary`) stay stuck in `Pending` with no node assigned. Inspect `/etc/kubernetes/manifests/kube-scheduler.yaml` on `controlplane`, fix the invalid flag (`--leader-elect=maybe` -> `--leader-elect=true` or misspelled port/command), and verify `kube-scheduler` returns to `Running` and `shipping-canary` schedules.

#### Scenario 2 — `etcd` Snapshot Restore to New Data Directory (Weight: 8% | Target: 10 min)
- **Context:** `k8s-order-hard` (SSH to `controlplane`)
- **Task:** Restore the `etcd` snapshot located at `/var/lib/etcd-backup/order-snapshot.db` into `/var/lib/etcd-restored`. Update `/etc/kubernetes/manifests/etcd.yaml` so its `hostPath` volume points to `/var/lib/etcd-restored`, wait for `etcd` and `kube-apiserver` to restart, and verify `kubectl get pods -n order-system` works.

#### Scenario 3 — Worker Node `NotReady` (`containerd` / `kubelet`) (Weight: 7% | Target: 8 min)
- **Context:** `k8s-order-hard` (SSH to `worker-1`)
- **Task:** Node `worker-1` is `NotReady`. SSH to `worker-1`, inspect `systemctl status containerd` and `systemctl status kubelet`, start/enable whichever service is down (or fix the `KUBECONFIG` path in `/var/lib/kubelet/config.yaml` / systemd drop-in), and confirm `worker-1` becomes `Ready`.

#### Scenario 4 — CoreDNS Outage Breaking Service Discovery (Weight: 6% | Target: 7 min)
- **Context:** `k8s-order-hard`
- **Task:** Pods in `order-system` cannot resolve `customer-db-svc.order-system.svc.cluster.local`. Inspect Deployment `coredns` in `kube-system` (currently scaled to `0` or using a broken `Corefile` ConfigMap), restore `2` healthy CoreDNS replicas, and verify DNS resolution from a test Pod.

#### Scenario 5 — Zero-Trust NetworkPolicy Isolation + DNS (Weight: 7% | Target: 8 min)
- **Context:** `k8s-order-hard`
- **Task:** In `order-system`, create a default-deny `NetworkPolicy` (`networking.k8s.io/v1`) named `default-deny-all` blocking all Ingress and Egress for all Pods (`podSelector: {}`). Then create policies (`allow-order-flows` and `allow-customer-db-ingress`) that allow:
  1. `ecommerce` (`app: ecommerce`) to receive TCP `8080` from `order-gateway` (`app: order-gateway`) and send TCP `5432` to `customer-db` (`app: customer-db`), plus UDP/TCP `53` for DNS.
  2. `customer-db` (`app: customer-db`) to receive TCP `5432` Ingress from `ecommerce` (`app: ecommerce`).

#### Scenario 6 — Gateway API `HTTPRoute` 404/503 Troubleshooting (Weight: 7% | Target: 7 min)
- **Context:** `k8s-order-hard`
- **Task:** `order-httproute` in `order-system` is not routing `/orders` traffic from `order-gateway`. Inspect `kubectl describe httproute order-httproute -n order-system`, fix the `parentRefs` sectionName typo (`http-listener` -> `http`) and `backendRefs` port (`80` -> `8080`), and confirm `Accepted: True`.

#### Scenario 7 — Service & `EndpointSlice` Selector + Port Mismatch (Weight: 6% | Target: 6 min)
- **Context:** `k8s-order-hard`
- **Task:** `inventory-db-svc` in `order-system` returns `Connection refused` and shows `<none>` endpoints. Fix both its `selector` (`tier: db` -> `app: inventory-db`) and `targetPort` (`5433` -> `5432`), then verify endpoints populate.

#### Scenario 8 — `Init:CrashLoopBackOff` in `shipping` (Weight: 6% | Target: 6 min)
- **Context:** `k8s-order-hard`
- **Task:** Pod `shipping-0` in `order-system` is stuck in `Init:CrashLoopBackOff`. Read its `initContainer` logs (`kubectl logs shipping-0 -n order-system -c wait-for-db`), fix the typo in the Service DNS name (`inventory-db-service` -> `inventory-db-svc`), and verify `shipping-0` reaches `Running`.

#### Scenario 9 — `ImagePullBackOff` & `imagePullSecret` Fix (Weight: 5% | Target: 5 min)
- **Context:** `k8s-order-hard`
- **Task:** Deployment `cybercheck` in `order-system` is stuck in `ImagePullBackOff` pulling from `registry.internal.example.com/cybercheck:v2`. Attach the existing Secret `regcred` (`imagePullSecrets`) to the `cybercheck` Deployment Pod spec (or `cybercheck-sa` ServiceAccount) and verify rollout succeeds.

#### Scenario 10 — Storage `Pending` (`WaitForFirstConsumer` + `nodeAffinity`) (Weight: 6% | Target: 6 min)
- **Context:** `k8s-order-hard`
- **Task:** `customer-db-pvc` in `order-system` is `Pending`. Inspect `kubectl describe pvc customer-db-pvc -n order-system`: the StorageClass `fast-ssd` uses `WaitForFirstConsumer`, and the only available PV `customer-db-pv` has `nodeAffinity` requiring `kubernetes.io/hostname: worker-2`, while `customer-db` Pod has `nodeSelector: kubernetes.io/hostname: worker-1`. Align the Pod's `nodeSelector` to `worker-2` and verify `Bound` + `Running`.

#### Scenario 11 — RBAC `403 Forbidden` Debugging (Weight: 5% | Target: 5 min)
- **Context:** `k8s-order-hard`
- **Task:** ServiceAccount `order-deployer` in `order-system` gets `deployments.apps is forbidden` when updating `ecommerce`. Inspect existing Roles/RoleBindings in `order-system`, add `update` and `patch` verbs to `order-deployer-role` for `deployments` (`apps`), and verify with `kubectl auth can-i`.

#### Scenario 12 — Kustomize Overlay Patch & Sidecar Permission Fix (Weight: 5% | Target: 5 min)
- **Context:** `k8s-order-hard`
- **Task:** The `ecommerce-audit` Deployment in `order-system` is managed via Kustomize at `/opt/kustomize/order-audit/overlays/prod/`. Its `log-writer` container fails with `Read-only file system` because a Kustomize patch sets `readOnly: true` on `log-writer`'s `/var/log/audit` mount. Fix the patch in `overlays/prod/` (keep `readOnly: true` on the `log-shipper` sidecar), preview with `kubectl kustomize`, apply with `kubectl apply -k`, and verify `2/2 Running`.

#### Scenario 13 — `ResourceQuota` Blocking ReplicaSet Scaling (Weight: 5% | Target: 5 min)
- **Context:** `k8s-order-hard`
- **Task:** Scaling `shipping` to `4` replicas in `order-system` fails silently. Run `kubectl describe rs -n order-system` to spot `exceeded quota: order-quota` (`pods: 10`), then patch `ResourceQuota` `order-quota` in `order-system` to allow `pods: "15"` and verify all `4` `shipping` Pods run.

#### Scenario 14 — CRD Inspection & Custom Resource Repair (`apiextensions.k8s.io/v1`) (Weight: 5% | Target: 5 min)
- **Context:** `k8s-order-hard`
- **Task:** List all `CustomResourceDefinitions` (`apiextensions.k8s.io/v1`) in the cluster and write their names to `/tmp/order-crds.txt`. Inspect the `orderpolicies.orders.example.com` CRD schema via `kubectl explain orderpolicies.spec`, fix the invalid field (`maxRetry` -> `maxRetries: 3`) in `/opt/cr/cybercheck-policy.yaml`, and apply it in `order-system`.

#### Scenario 15 — Approve CSR (`certificates.k8s.io/v1`) & Bind ClusterRole (Weight: 5% | Target: 5 min)
- **Context:** `k8s-order-hard`
- **Task:** A `CertificateSigningRequest` (`certificates.k8s.io/v1`) named `maya-ops` is `Pending`. Approve it with `kubectl certificate approve maya-ops`, then create a `RoleBinding` named `maya-order-view` in `order-system` binding user `maya-ops` to ClusterRole `view`.

#### Scenario 16 — HPA Showing `<unknown>/70%` (Weight: 5% | Target: 5 min)
- **Context:** `k8s-order-hard`
- **Task:** `ecommerce-hpa` in `order-system` displays `<unknown>/70%` under `TARGETS`. Inspect `ecommerce` Deployment, add `resources.requests.cpu: 100m` to its container, and confirm HPA reads live CPU utilization.

#### Scenario 17 — Canary Traffic Split via `HTTPRoute` (Weight: 5% | Target: 6 min)
- **Context:** `k8s-order-hard`
- **Task:** Update `order-httproute` in `order-system` so `/orders` splits traffic `90%` to `ecommerce-svc` (port `8080`) and `10%` to `ecommerce-canary-svc` (port `8080`).

---

### Grading Rubric (100 Points Total — Pass >= 66)

| Scenario | Domain | Weight | Key Grader Check |
|---|---|---|---|
| 1. `kube-scheduler` Fix | Troubleshooting (30%) | 7% | `kube-scheduler-controlplane` is `Running`; `shipping-canary` is `Running` |
| 2. `etcd` Restore | Cluster Arch (25%) | 8% | `etcd.yaml` uses `/var/lib/etcd-restored`; `kubectl get pods -n order-system` succeeds |
| 3. `worker-1` `NotReady` | Troubleshooting (30%) | 7% | `kubectl get nodes` shows `worker-1` as `Ready` |
| 4. CoreDNS Outage | Troubleshooting (30%) | 6% | `coredns` has `2/2` Ready; `nslookup customer-db-svc.order-system.svc.cluster.local` passes |
| 5. Zero-Trust NetPol | Networking (20%) | 7% | `default-deny-all` + `allow-order-flows` active with UDP/TCP `53` |
| 6. `HTTPRoute` Fix | Networking (20%) | 7% | `order-httproute` `parentRefs` uses `http` and `backendRefs` uses `8080` |
| 7. `inventory-db-svc` | Networking (20%) | 6% | `EndpointSlice` non-empty; `targetPort: 5432` |
| 8. `Init:CrashLoopBackOff` | Troubleshooting (30%) | 6% | `shipping-0` reaches `Running` after DNS typo fix |
| 9. `ImagePullBackOff` | Troubleshooting (30%) | 5% | `cybercheck` uses `regcred` and reaches `Running` |
| 10. PVC `WaitForFirstConsumer` | Storage (10%) | 6% | `customer-db-pvc` is `Bound`; Pod runs on `worker-2` |
| 11. RBAC `403` Fix | Cluster Arch (25%) | 5% | `kubectl auth can-i update deploy --as=system:serviceaccount:order-system:order-deployer -n order-system` returns `yes` |
| 12. Kustomize & Sidecar | Cluster Arch (25%) | 5% | `kubectl apply -k` succeeds; `ecommerce-audit` is `2/2 Running` |
| 13. `ResourceQuota` Fix | Cluster Arch (25%) | 5% | `order-quota` allows `pods: "15"`; `shipping` has `4/4` Ready |
| 14. CRD & CR Repair | Cluster Arch (25%) | 5% | `/tmp/order-crds.txt` populated; `OrderPolicy` CR applied cleanly |
| 15. CSR Approval | Cluster Arch (25%) | 5% | `maya-ops` CSR `Approved,Issued`; `maya-order-view` RoleBinding exists |
| 16. HPA `<unknown>` Fix | Workloads (15%) | 5% | `ecommerce` has `requests.cpu: 100m`; HPA shows numeric `%` |
| 17. Canary `HTTPRoute` | Networking (20%) | 5% | `order-httproute` weights `90` / `10` on port `8080` |

---

### Full Command-by-Command Walkthrough (Scenarios 1–17)

```bash
# Scenario 1: Fix kube-scheduler (on controlplane)
sudo sed -i 's/--leader-elect=maybe/--leader-elect=true/' \
  /etc/kubernetes/manifests/kube-scheduler.yaml
kubectl get pods -n kube-system -l component=kube-scheduler

# Scenario 2: etcd Restore (on controlplane)
sudo etcdutl snapshot restore /var/lib/etcd-backup/order-snapshot.db \
  --data-dir=/var/lib/etcd-restored
# Edit /etc/kubernetes/manifests/etcd.yaml:
# update volumes[name=etcd-data].hostPath.path -> /var/lib/etcd-restored
# Wait 45s for kubelet to restart etcd and kube-apiserver, then verify:
kubectl get pods -n order-system

# Scenario 3: Fix worker-1 NotReady (on worker-1)
sudo systemctl enable --now containerd kubelet
kubectl get nodes

# Scenario 4: Fix CoreDNS
kubectl scale deploy coredns -n kube-system --replicas=2
kubectl rollout status deploy/coredns -n kube-system

# Scenario 5: Default-Deny + Allow Flows NetworkPolicies
kubectl apply -f labs/day-29/working/02-order-default-deny-netpol.yaml
kubectl apply -f labs/day-29/working/03-order-allow-flows-netpol.yaml

# Scenario 6: Fix order-httproute
kubectl describe httproute order-httproute -n order-system
kubectl patch httproute order-httproute -n order-system --type=json -p='[
  {"op":"replace","path":"/spec/parentRefs/0/sectionName","value":"http"},
  {"op":"replace","path":"/spec/rules/0/backendRefs/0/port","value":8080}
]'

# Scenario 7: Fix inventory-db-svc
kubectl patch svc inventory-db-svc -n order-system --type='json' -p='[
  {"op":"replace","path":"/spec/selector","value":{"app":"inventory-db"}},
  {"op":"replace","path":"/spec/ports/0/targetPort","value":5432}
]'

# Scenario 8: Fix shipping-0 Init:CrashLoopBackOff
kubectl logs shipping-0 -n order-system -c wait-for-db
# Patch initContainer command: inventory-db-service -> inventory-db-svc

# Scenario 9: Fix ImagePullBackOff
kubectl patch deploy cybercheck -n order-system -p \
  '{"spec":{"template":{"spec":{"imagePullSecrets":[{"name":"regcred"}]}}}}'

# Scenario 10: Fix WaitForFirstConsumer PVC
kubectl describe pvc customer-db-pvc -n order-system
kubectl patch deploy customer-db -n order-system -p \
  '{"spec":{"template":{"spec":{"nodeSelector":{"kubernetes.io/hostname":"worker-2"}}}}}'

# Scenario 11: Fix RBAC 403
kubectl patch role order-deployer-role -n order-system --type=json -p='[
  {"op":"replace","path":"/rules/0/verbs","value":["get","list","watch","update","patch"]}
]'
kubectl auth can-i update deploy -n order-system \
  --as=system:serviceaccount:order-system:order-deployer

# Scenario 12: Fix Kustomize Overlay Patch & Sidecar readOnly: true
# Remove readOnly: true from log-writer in /opt/kustomize/order-audit/overlays/prod/
kubectl kustomize /opt/kustomize/order-audit/overlays/prod/
kubectl apply -k /opt/kustomize/order-audit/overlays/prod/
kubectl rollout status deploy/ecommerce-audit -n order-system

# Scenario 13: Fix ResourceQuota
kubectl describe rs -n order-system
kubectl patch resourcequota order-quota -n order-system \
  -p '{"spec":{"hard":{"pods":"15"}}}'

# Scenario 14: Inspect CRDs & Fix Custom Resource (apiextensions.k8s.io/v1)
kubectl get crds -o custom-columns=NAME:.metadata.name --no-headers > /tmp/order-crds.txt
kubectl explain orderpolicies.spec
sed -i 's/maxRetry:/maxRetries:/' /opt/cr/cybercheck-policy.yaml
kubectl apply -f /opt/cr/cybercheck-policy.yaml -n order-system

# Scenario 15: Approve CSR (certificates.k8s.io/v1) & Bind Role
kubectl certificate approve maya-ops
kubectl create rolebinding maya-order-view -n order-system \
  --clusterrole=view --user=maya-ops

# Scenario 16: Fix HPA <unknown>
kubectl set resources deploy ecommerce -n order-system --requests=cpu=100m
kubectl get hpa ecommerce-hpa -n order-system

# Scenario 17: Canary 90/10 HTTPRoute
kubectl apply -f labs/day-29/working/01-order-httproute.yaml
```

<div class="callout-interview">
<strong>Hire-Ready Interview Signal:</strong> If an interviewer asks <em>"Walk me through how you debug a Service in Kubernetes that returns Connection Refused or times out"</em>, answer with the 4-step chain: (1) Check <code>kubectl get endpointslices</code> to confirm healthy Pod IPs exist; (2) verify <code>Service.selector</code> matches <code>Pod.metadata.labels</code> and <code>targetPort</code> matches <code>containerPort</code>; (3) test CoreDNS with <code>nslookup</code>; (4) inspect <code>NetworkPolicy</code> ingress and egress rules (including port <code>53</code>).
</div>

---

## Section D: Multi-File Code Walkthrough & Connection Map

Inspect the four Hard-Mode Gateway API and Zero-Trust `NetworkPolicy` manifests in `labs/day-29/working/`.

### File 1: `00-order-gateway.yaml`
```yaml
apiVersion: gateway.networking.k8s.io/v1
kind: Gateway
metadata:
  name: order-gateway                 # [LINK A] Referenced by HTTPRoute
  namespace: order-system             # [LINK D]
spec:
  gatewayClassName: nginx
  listeners:
    - name: http                      # [LINK A] Matches parentRefs.sectionName
      protocol: HTTP
      port: 80
      allowedRoutes:
        namespaces:
          from: Same                  # Only routes in order-system can attach
```

### File 2: `01-order-httproute.yaml`
```yaml
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: order-httproute
  namespace: order-system             # [LINK D]
spec:
  parentRefs:
    - name: order-gateway             # [LINK A] Must match Gateway name
      sectionName: http               # [LINK A] Must match listener name
  rules:
    - matches:
        - path:
            type: PathPrefix
            value: /orders
      backendRefs:
        - name: ecommerce-svc         # [LINK B] 90% stable traffic
          port: 8080
          weight: 90
        - name: ecommerce-canary-svc  # [LINK B] 10% canary traffic
          port: 8080
          weight: 10
```

### File 3: `02-order-default-deny-netpol.yaml`
```yaml
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: default-deny-all
  namespace: order-system             # [LINK D] Blocks all traffic by default
spec:
  podSelector: {}                     # Applies to EVERY Pod in order-system
  policyTypes:
    - Ingress
    - Egress
```

### File 4: `03-order-allow-flows-netpol.yaml`
```yaml
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: allow-order-flows
  namespace: order-system             # [LINK D]
spec:
  podSelector:
    matchLabels:
      app: ecommerce                  # [LINK C] Rules for ecommerce Pods
  policyTypes:
    - Ingress
    - Egress
  ingress:
    - from:
        - podSelector:
            matchLabels:
              app: order-gateway      # [LINK C] Allows Gateway -> ecommerce
      ports:
        - protocol: TCP
          port: 8080
  egress:
    - to:
        - podSelector:
            matchLabels:
              app: customer-db        # [LINK C] Allows ecommerce -> customer-db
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
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: allow-customer-db-ingress
  namespace: order-system             # [LINK D] Required under default-deny!
spec:
  podSelector:
    matchLabels:
      app: customer-db                # [LINK C] Allows Ingress to customer-db
  policyTypes:
    - Ingress
  ingress:
    - from:
        - podSelector:
            matchLabels:
              app: ecommerce          # Only ecommerce can connect on 5432
      ports:
        - protocol: TCP
          port: 5432
```

### The 4 File-Connection Chains Map

```text
[Namespace: order-system] [LINK D]
   |
   +--[LINK A]--> 00-order-gateway.yaml (listener: http:80)
   |                 ^
   |                 | parentRefs: order-gateway / sectionName: http
   +--[LINK B]--> 01-order-httproute.yaml (/orders)
   |                 |--> 90% ecommerce-svc:8080
   |                 +--> 10% ecommerce-canary-svc:8080
   |
   +--[LINK C]--> 02-order-default-deny-netpol.yaml (blocks all by default)
                     + 03-order-allow-flows-netpol.yaml (Egress + DB Ingress):
                        [order-gateway] --(8080)--> [ecommerce] --(5432)--> [customer-db]
                                                         |
                                                         +--(UDP/TCP 53)--> CoreDNS
```

---

## Section E: "Review the AI's Code" Audit Challenge

An AI assistant generated `labs/day-29/ai-audit-broken/hard-mode-ai-pr.yaml` to configure the Gateway canary route and zero-trust `NetworkPolicy`. Find **3 subtle production bugs** before applying it.

```yaml
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: order-httproute
  namespace: order-system
spec:
  parentRefs:
    - name: order-gateway
      sectionName: http-listener
  rules:
    - matches:
        - path:
            type: PathPrefix
            value: /orders
      backendRefs:
        - name: ecommerce-svc
          port: 80
          weight: 90
        - name: ecommerce-canary-svc
          port: 8080
          weight: 10
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: allow-order-flows
  namespace: order-system
spec:
  podSelector:
    matchLabels:
      app: ecommerce
  policyTypes:
    - Ingress
    - Egress
  ingress:
    - from:
        - podSelector:
            matchLabels:
              app: order-gateway
      ports:
        - protocol: TCP
          port: 8080
  egress:
    - to:
        - podSelector:
            matchLabels:
              app: customer-db
      ports:
        - protocol: TCP
          port: 5432
```

### Audit Answer Key

1. **Wrong `sectionName: http-listener`:** `order-gateway` defines its listener as `name: http`. Because `sectionName` does not match, `order-httproute` fails to attach (`Accepted: False`).
2. **Wrong `backendRefs` port (`80` instead of `8080`):** `ecommerce-svc` listens on port `8080`. Sending `90%` of `/orders` traffic to port `80` breaks 9 out of 10 shopper requests.
3. **Missing DNS port `53` in `egress`:** <mark class="attn-highlight">Under `default-deny-all`, allow UDP/TCP `53` to `kube-dns`</mark>—without it, `ecommerce` cannot resolve `customer-db-svc` or `cybercheck-svc`.

---

## Section F: CKA Exam Speed & Inspection Toolkit

When `kubectl` or Pods fail in Hard Mode, use these exact node and cluster commands:

```bash
# 1. Inspect containers directly on a node when kube-apiserver is down
sudo crictl ps -a

# 2. Read live kubelet errors on a NotReady worker node
sudo journalctl -u kubelet -n 50 --no-pager

# 3. Check previous crashed container logs
kubectl logs shipping-0 -n order-system --previous

# 4. Run a 10-second DNS and port probe inside order-system
kubectl run net-probe --rm -it --image=busybox:1.36 -n order-system --restart=Never -- \
  sh -c "nslookup customer-db-svc && nc -zv customer-db-svc 5432"
```

---

## Section G: End-of-Day CKA Practice Exam Questions (2 Tasks)

Complete both hard-mode tasks in your practice cluster before checking the solutions.

### Task 1: Multi-Layer `Service` + `NetworkPolicy` Repair (Target: 7 Minutes)
- **Context:** Namespace `order-system`.
- **Requirements:**
  1. Create a Deployment `customer-db` (`postgres:16-alpine`, 1 replica, label `app=customer-db`, containerPort `5432`, env `POSTGRES_PASSWORD=demo`).
  2. Create a Service `customer-db-svc` exposing port `5432` targeting `5432` for `app=customer-db`.
  3. Apply `default-deny-all` and `allow-order-flows` so only `app=ecommerce` can reach `customer-db` on TCP `5432`.

### Task 2: `HTTPRoute` Canary Validation (Target: 5 Minutes)
- **Context:** Namespace `order-system` (if Gateway API CRDs are installed, validate with `kubectl apply`; otherwise validate YAML syntax with `--dry-run=client`).
- **Requirements:**
  1. Create `00-order-gateway.yaml` and `01-order-httproute.yaml` with a `90/10` split between `ecommerce-svc:8080` and `ecommerce-canary-svc:8080`.
  2. Write the `backendRefs` names and weights to `/tmp/canary-split.txt`.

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
  name: customer-db
  namespace: order-system
spec:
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
            - name: POSTGRES_PASSWORD
              value: demo
EOF

kubectl expose deploy customer-db -n order-system \
  --name=customer-db-svc --port=5432 --target-port=5432
kubectl apply -f labs/day-29/working/02-order-default-deny-netpol.yaml
kubectl apply -f labs/day-29/working/03-order-allow-flows-netpol.yaml

# Verification
kubectl get endpointslices -n order-system -l kubernetes.io/service-name=customer-db-svc
kubectl get netpol -n order-system
```
</div>

<div class="callout-solution">
<strong>Task 2 Solution & Verification:</strong>

```bash
# Validate Gateway & HTTPRoute (use --dry-run=client if Gateway CRDs are not installed)
kubectl apply --dry-run=client -f labs/day-29/working/00-order-gateway.yaml
kubectl apply --dry-run=client -f labs/day-29/working/01-order-httproute.yaml

cat <<'EOF' > /tmp/canary-split.txt
ecommerce-svc:8080 weight=90
ecommerce-canary-svc:8080 weight=10
EOF
cat /tmp/canary-split.txt
```
</div>
