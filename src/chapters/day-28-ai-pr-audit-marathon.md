# Day 28: AI-Generated PR Audit Marathon & Weak-Area Drilling

**CKA Exam Domain:** Troubleshooting (30%) & Cross-Domain Review (RBAC, Networking, Storage, Workloads)  
**Online Order System Focus:** Auditing AI-generated Pull Requests across all 7 `order-system` components (`Gateway/HTTPRoute`, `ecommerce`, `customer-db`, `cybercheck`, external Credit Card API, `shipping`, `inventory-db`) plus `fast-ssd`, RBAC, NetworkPolicies, PDB, and HPA.

---

## Section A: Before You Read — Plain-English Keywords

Before we audit AI-written Kubernetes YAML at speed, let us define every review term in plain English.

| Keyword | Plain-English Meaning |
|---|---|
| **AI Hallucination (in YAML)** | When an AI assistant invents a plausible-looking field, port, or label that passes YAML syntax checks but fails or misbehaves in a real cluster. |
| **Silent Misconfiguration** | A bug where `kubectl apply` succeeds with zero errors, yet traffic drops, storage hangs, or security breaks quietly in the background. |
| **Selector Drift** | When a `Service`, `NetworkPolicy`, or `PodDisruptionBudget` uses a label selector (like `app: cybercheck-api`) that does not match the Pod's actual label (`app: cybercheck`). |
| **Over-Privileged RBAC** | Granting wildcard permissions (`verbs: ["*"]` or `resources: ["secrets"]`) to a ServiceAccount when the app only needs read access to one Secret. |
| **DNS Egress Trap** | Writing an egress `NetworkPolicy` that allows outbound HTTPS (`443`) to an external API, while accidentally blocking UDP/TCP port `53` to CoreDNS. |
| **Missing Resource Requests** | Leaving `resources.requests.cpu` off a container, which makes an `HorizontalPodAutoscaler` show `<unknown>` and refuse to scale. |
| **Weak-Area Drilling** | Turning every missed question from Mock Exam #1 into a focused 10-minute hands-on drill until the command becomes muscle memory. |
| **Server-Side Dry Run** | Running `kubectl apply --dry-run=server -f file.yaml` to catch schema, quota, and admission errors before changing the live cluster. |

---

## Section B: The Big Picture & Everyday Analogy

In the AI era, junior engineers can generate 300 lines of Kubernetes YAML in four seconds. That speed is dangerous if nobody knows how to read what the AI just wrote.

Think of an AI PR Audit like **a senior home inspector walking through a house built by a fast-talking contractor**:

1. **The paint looks great, so syntax checks pass.** `yamllint` and `kubectl apply` rarely catch logic bugs. A `Service` pointing to `targetPort: 8080` while the container listens on `8443` is valid YAML—it just drops 100% of customer payments.
2. **Every bug hides at a connection seam.** In our `order-system`, AI rarely breaks a single line in isolation; it breaks the **4 File-Connection Chains** (RBAC identity, Storage binding, Selector/Port wiring, and Namespace/NetworkPolicy boundaries).
3. **Auditing builds CKA troubleshooting speed.** When you train your eyes to spot 3 hidden bugs in a 60-line PR in under 4 minutes, finding a broken `Service` or `NetworkPolicy` on the CKA exam feels effortless.

---

## Section C: Deep-Dive Textbook Walkthrough

### 1. The 5-Pass AI PR Audit Checklist (Under 4 Minutes per PR)

Whenever an AI assistant opens a Pull Request touching `order-system`, never read top-to-bottom like a novel. Run these **5 targeted passes** instead:

1. **Pass 1 — Namespace & Scope Check:** Does every namespaced resource (`Deployment`, `Service`, `Role`, `NetworkPolicy`, `PVC`) explicitly set `namespace: order-system`? Watch out for `ClusterRoleBinding` when a `RoleBinding` was intended, or `Gateway` `HTTPRoute` crossing namespaces without `ReferenceGrant`.
2. **Pass 2 — The 4 Connection Chains Check:** Trace every `name` and `label` across files:
   - `ServiceAccount` <-> `RoleBinding.subjects` <-> `Role`
   - `StorageClass` <-> `PVC.storageClassName` <-> `Deployment.volumes`
   - `Deployment.template.labels` <-> `Service.selector` <-> `PDB.selector` <-> `NetPol.podSelector`
   - `Deployment.containerPort` <-> `Service.targetPort` <-> `Probe.port` <-> `NetPol.ports`
3. **Pass 3 — Security & Least-Privilege Check:** Check `securityContext` (`runAsNonRoot: true`, `allowPrivilegeEscalation: false`, `readOnlyRootFilesystem: true`) and verify `Role` rules do not use `"*"` on `secrets` or `pods/exec`.
4. **Pass 4 — Availability & Scaling Check:** Does every production Deployment have `resources.requests` (for HPA), `readinessProbe` (for zero-downtime rollouts), and a `PodDisruptionBudget` (`minAvailable` < `replicas`)?
5. **Pass 5 — NetworkPolicy Egress & DNS Check:** If `policyTypes` includes `Egress`, did the AI remember to allow UDP and TCP port `53` for CoreDNS? Without port `53`, `cybercheck` cannot even resolve the external Credit Card API hostname!

### 2. Six Classic AI PR Bug Patterns in `order-system`

| Component | What AI Commonly Writes | Why It Fails in Production |
|---|---|---|
| **Gateway / HTTPRoute** | `backendRefs` port `80` when `ecommerce-svc` listens on `8080` | Gateway returns `502/503` to every shopper |
| **ecommerce + HPA** | `HorizontalPodAutoscaler` added, but container omits `resources.requests.cpu` | HPA shows `<unknown>/70%` and never scales |
| **customer-db + PVC** | `accessModes: [ReadWriteMany]` on `fast-ssd` StorageClass | PVC stays `Pending` forever |
| **cybercheck + External API** | Egress `NetworkPolicy` allows `443` only, forgetting DNS `53` | Fraud checks time out on DNS lookup |
| **shipping + PDB** | `minAvailable: 100%` on a 2-replica Deployment | `kubectl drain` hangs forever during node patching |
| **inventory-db + Probes** | `livenessProbe` `initialDelaySeconds: 2` on slow-booting DB | `kubelet` kills DB in an endless `CrashLoopBackOff` |

### 3. Weak-Area Drilling Matrix (After Mock Exam #1)

Do not re-read chapters you already aced. Use your Mock Exam #1 rubric score to run **10-minute targeted drills**:

- **Missed Scenario 2 (`etcd`) or 13 (`kube-apiserver`):** Practice reading `/etc/kubernetes/manifests/*.yaml` and running `etcdctl snapshot save` + `etcdutl snapshot restore` twice from memory.
- **Missed Scenario 10 (`Gateway/HTTPRoute`) or 11 (`NetworkPolicy`):** Practice `kubectl explain httproute.spec.rules` and writing an ingress+egress `NetworkPolicy` with DNS port `53` in 4 minutes.
- **Missed Scenario 15 (`PVC Pending`) or 16 (`CrashLoopBackOff`):** Practice the 3-command triage loop: `kubectl get events`, `kubectl describe pod`, `kubectl logs --previous`.

<div class="callout-interview">
<strong>Hire-Ready Interview Signal:</strong> If an interviewer asks <em>"How do you safely adopt AI coding assistants for Kubernetes manifests on a platform team?"</em>, answer: Never trust valid YAML syntax alone. Enforce server-side dry-run validation (<code>kubectl apply --dry-run=server</code>), audit the four connection seams (RBAC, Storage, Selectors/Ports, and NetworkPolicy DNS egress), and require policy gates for non-root containers and least-privilege Roles.
</div>

---

## Section D: Multi-File Code Walkthrough & Connection Map

Let us inspect four production-hardened manifests in `labs/day-28/working/` for `cybercheck` (our fraud-scoring service that reads `cc-api-secret` and calls the external Credit Card API on port `443`).

### File 1: `00-cybercheck-sa-rbac.yaml`
```yaml
apiVersion: v1
kind: ServiceAccount
metadata:
  name: cybercheck-sa                 # [LINK A] Bound to Role & Deployment
  namespace: order-system             # [LINK D]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata:
  name: cybercheck-secret-reader      # [LINK A] Least-privilege Role
  namespace: order-system             # [LINK D]
rules:
  - apiGroups: [""]
    resources: ["secrets"]
    resourceNames: ["cc-api-secret"]  # Scoped to ONE Secret only
    verbs: ["get"]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: RoleBinding
metadata:
  name: cybercheck-secret-bind
  namespace: order-system             # [LINK D]
subjects:
  - kind: ServiceAccount
    name: cybercheck-sa               # [LINK A] Matches ServiceAccount
    namespace: order-system
roleRef:
  apiGroup: rbac.authorization.k8s.io
  kind: Role
  name: cybercheck-secret-reader      # [LINK A] Matches Role
```

### File 2: `01-cybercheck-deploy.yaml`
```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: cybercheck
  namespace: order-system             # [LINK D]
spec:
  replicas: 2
  selector:
    matchLabels:
      app: cybercheck                 # [LINK C] Matches template labels
  template:
    metadata:
      labels:
        app: cybercheck               # [LINK C] Matched by Service/PDB/NetPol
    spec:
      serviceAccountName: cybercheck-sa # [LINK A] Uses least-privilege SA
      securityContext:
        runAsNonRoot: true
        runAsUser: 1000
      containers:
        - name: cybercheck
          image: nginxinc/nginx-unprivileged:1.27
          ports:
            - containerPort: 8443     # [LINK B] Matches Service targetPort
          env:
            - name: CC_API_URL
              value: "https://api.creditcard.example.com/v1/score"
          resources:
            requests:
              cpu: 100m
              memory: 128Mi
          securityContext:
            allowPrivilegeEscalation: false
          readinessProbe:
            tcpSocket:
              port: 8443              # [LINK B] Matches containerPort
            initialDelaySeconds: 3
```

### File 3: `02-cybercheck-svc-pdb.yaml`
```yaml
apiVersion: v1
kind: Service
metadata:
  name: cybercheck-svc
  namespace: order-system             # [LINK D]
spec:
  selector:
    app: cybercheck                   # [LINK C] Matches Pod label
  ports:
    - name: https
      port: 8443
      targetPort: 8443                # [LINK B] Matches containerPort 8443
---
apiVersion: policy/v1
kind: PodDisruptionBudget
metadata:
  name: cybercheck-pdb
  namespace: order-system             # [LINK D]
spec:
  minAvailable: 1                     # Safe for 2-replica node drains
  selector:
    matchLabels:
      app: cybercheck                 # [LINK C] Matches Pod label
```

### File 4: `03-cybercheck-netpol.yaml`
```yaml
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: cybercheck-netpol
  namespace: order-system             # [LINK D]
spec:
  podSelector:
    matchLabels:
      app: cybercheck                 # [LINK C] Protects cybercheck Pods
  policyTypes:
    - Ingress
    - Egress
  ingress:
    - from:
        - podSelector:
            matchLabels:
              app: ecommerce          # Only ecommerce can call cybercheck
      ports:
        - protocol: TCP
          port: 8443                  # [LINK B] Matches containerPort 8443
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
          port: 53                    # Required for DNS resolution!
        - protocol: TCP
          port: 53
    - to:
        - ipBlock:
            cidr: 0.0.0.0/0           # External Credit Card API
            except:
              - 10.0.0.0/8            # Block internal cluster/private IPs
              - 172.16.0.0/12
              - 192.168.0.0/16
      ports:
        - protocol: TCP
          port: 443
```

### The 4 File-Connection Chains Map

```text
[Namespace: order-system] [LINK D]
   |
   +--[LINK A]--> ServiceAccount(cybercheck-sa)
   |                 |-- RoleBinding --> Role(cybercheck-secret-reader)
   |                 +-- mounted in Deployment(cybercheck)
   |
   +--[LINK B]--> Port Wiring: containerPort(8443) == readinessProbe(8443)
   |                 == Service targetPort(8443) == NetPol ingress port(8443)
   |
   +--[LINK C]--> Label Selector: [app: cybercheck]
                     Deployment --> Service(cybercheck-svc)
                                --> PDB(cybercheck-pdb)
                                --> NetPol(cybercheck-netpol)
                                      |-- Ingress from: [app: ecommerce]
                                      +-- Egress to: DNS(53) + External CC API(443)
```

---

## Section E: "Review the AI's Code" Audit Challenge

An AI assistant generated `labs/day-28/ai-audit-broken/cybercheck-ai-pr.yaml` for `cybercheck`. Spot **3 subtle production bugs** before merging the PR.

```yaml
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata:
  name: cybercheck-secret-reader
  namespace: order-system
rules:
  - apiGroups: [""]
    resources: ["secrets"]
    verbs: ["*"]
---
apiVersion: v1
kind: Service
metadata:
  name: cybercheck-svc
  namespace: order-system
spec:
  selector:
    app: cybercheck
  ports:
    - name: https
      port: 8443
      targetPort: 8080
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: cybercheck-netpol
  namespace: order-system
spec:
  podSelector:
    matchLabels:
      app: cybercheck
  policyTypes:
    - Ingress
    - Egress
  ingress:
    - from:
        - podSelector:
            matchLabels:
              app: ecommerce
      ports:
        - protocol: TCP
          port: 8443
  egress:
    - to:
        - ipBlock:
            cidr: 0.0.0.0/0
      ports:
        - protocol: TCP
          port: 443
```

### Audit Answer Key

1. **Over-privileged `Role` (`verbs: ["*"]` with no `resourceNames`):** <mark class="attn-highlight">Never merge RBAC `verbs: ["*"]` without `resourceNames`</mark>—this lets `cybercheck` read, edit, or delete *every* Secret in `order-system` (including `customer-db` passwords). Scope it to `verbs: ["get"]` and `resourceNames: ["cc-api-secret"]`.
2. **Port mismatch (`targetPort: 8080` vs `containerPort: 8443`):** `cybercheck` listens on `8443`, so forwarding traffic to `8080` causes immediate `Connection Refused` errors for `ecommerce`.
3. **Missing DNS egress rule (port `53`):** Because `policyTypes` includes `Egress` and only allows TCP `443`, <mark class="attn-highlight">CoreDNS lookups on UDP/TCP `53` are dropped</mark>—`cybercheck` can never resolve `api.creditcard.example.com`.

---

## Section F: CKA Exam Speed & Inspection Toolkit

Use these commands to audit any YAML PR or broken cluster resource in seconds:

```bash
# 1. Preview exact live changes before applying a PR
kubectl diff -f labs/day-28/working/

# 2. Validate against the live API server without saving anything
kubectl apply --dry-run=server -f labs/day-28/working/

# 3. Verify least-privilege RBAC for any ServiceAccount
kubectl auth can-i --list -n order-system \
  --as=system:serviceaccount:order-system:cybercheck-sa

# 4. Check recent Warning events sorted chronologically
kubectl get events -n order-system --field-selector type=Warning --sort-by=.lastTimestamp
```

---

## Section G: End-of-Day CKA Practice Exam Questions (2 Tasks)

Complete both weak-area drill tasks in your practice cluster before checking the solutions.

### Task 1: Fix & Harden a Broken AI Service + PDB (Target: 6 Minutes)
- **Context:** Namespace `order-system`.
- **Requirements:**
  1. Create a Deployment named `ecommerce-v2` with `2` replicas (`nginx:1.27`), containerPort `8080`, label `app=ecommerce-v2`, and CPU request `50m`.
  2. Create a Service named `ecommerce-v2-svc` exposing port `80` targeting `targetPort: 8080` for `app=ecommerce-v2`.
  3. Create a `PodDisruptionBudget` named `ecommerce-v2-pdb` with `minAvailable: 1` for `app=ecommerce-v2`.

### Task 2: NetworkPolicy Egress with DNS Allowance (Target: 6 Minutes)
- **Context:** Namespace `order-system`.
- **Requirements:**
  1. Create a `NetworkPolicy` named `shipping-egress-allow` applying to Pods labeled `app=shipping`.
  2. Set `policyTypes: ["Egress"]`.
  3. Allow egress on UDP/TCP port `53` (for DNS) and TCP port `5432` to Pods labeled `app=inventory-db`.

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
  name: ecommerce-v2
  namespace: order-system
spec:
  replicas: 2
  selector:
    matchLabels:
      app: ecommerce-v2
  template:
    metadata:
      labels:
        app: ecommerce-v2
    spec:
      containers:
        - name: nginx
          image: nginx:1.27
          ports:
            - containerPort: 8080
          resources:
            requests:
              cpu: 50m
EOF

kubectl expose deploy ecommerce-v2 -n order-system \
  --name=ecommerce-v2-svc --port=80 --target-port=8080
kubectl create pdb ecommerce-v2-pdb -n order-system \
  --selector=app=ecommerce-v2 --min-available=1

# Verification
kubectl get endpointslices -n order-system -l kubernetes.io/service-name=ecommerce-v2-svc
kubectl get pdb ecommerce-v2-pdb -n order-system
```
</div>

<div class="callout-solution">
<strong>Task 2 Solution & Verification:</strong>

```bash
cat <<'EOF' | kubectl apply -f -
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: shipping-egress-allow
  namespace: order-system
spec:
  podSelector:
    matchLabels:
      app: shipping
  policyTypes:
    - Egress
  egress:
    - ports:
        - protocol: UDP
          port: 53
        - protocol: TCP
          port: 53
    - to:
        - podSelector:
            matchLabels:
              app: inventory-db
      ports:
        - protocol: TCP
          port: 5432
EOF

# Verification
kubectl describe netpol shipping-egress-allow -n order-system
```
</div>
