# Day 7: Week 1 Review & Capstone Lab (Wiring the Core Online Order System)

**CKA Exam Domain:** Week 1 Synthesis — Architecture, Workloads, Probes, Config & Storage  
**Online Order System Focus:** Wiring all 6 core components (`ecommerce`, `customer-db`, `cybercheck`, `shipping`, `inventory-db`, `nightly-stock-audit`) together inside `order-system`.

---

## Section A: Before You Read — Plain-English Keywords

Today is our Week 1 capstone. Instead of introducing brand-new concepts, let us review the core vocabulary that powers our entire **Online Order System**.

| Keyword | Plain-English Meaning |
|---|---|
| **Control Plane vs Worker** | The brain (`apiserver`, `etcd`, `scheduler`, `controller-manager`) decides *what* should run; Worker Nodes (`kubelet`, `containerd`, `kube-proxy`) actually *run* the containers. |
| **4 File Connection Chains** | The four links across split YAML files: [1] Traffic, [2] Config/Secret, [3] Storage, and [4] Identity & Ownership. |
| **Deployment vs StatefulSet** | Deployments run interchangeable stateless apps (`ecommerce`, `cybercheck`, `shipping`); StatefulSets run stateful databases (`customer-db`, `inventory-db`) with sticky names and disks. |
| **ClusterIP vs Headless** | `ClusterIP` (`ecommerce-svc`) load-balances traffic across all Ready Pods. `clusterIP: None` (`customer-db-headless`) returns direct Pod DNS records (`customer-db-0.customer-db-headless`). |
| **Readiness vs Liveness** | `readinessProbe` controls whether a Pod receives traffic in `EndpointSlices`; `livenessProbe` restarts a frozen container. |
| **ConfigMap vs Secret** | ConfigMaps hold plain settings (`DB_HOST`, `LOG_LEVEL`); Secrets hold sensitive credentials (`API_KEY`, DB passwords) and should be mounted safely with non-root `securityContext`. |
| **Job vs CronJob** | Jobs run once to completion (`exit 0`); CronJobs (`nightly-stock-audit`) launch Jobs on a recurring schedule (`0 2 * * *`). |

---

## Section B: The Big Picture & Everyday Analogy

Over the past six days, you built every individual piece of the **Online Order System**. Today, we plug all six pieces into one live, self-healing architecture inside the `order-system` namespace.

Picture **a modern automated e-commerce fulfillment center**:

1. **The Storefront Counter (`ecommerce`, `:80 -> 8080`)** greets customers, reads its welcome binder (`ecommerce-config`), and saves customer orders into **Filing Vault D1 (`customer-db-0` via `customer-db-headless:5432`)**.
2. **The Fraud & Card Desk (`cybercheck`, `:80 -> 8081`)** verifies credit cards using its sealed safe-deposit key (`cc-api-creds`), running as a locked-down non-root worker (`runAsUser: 10001`).
3. **The Warehouse Dispatch (`shipping`, `:80 -> 8082`)** checks its dispatch guide (`shipping-config`), reserves stock in **Filing Vault D2 (`inventory-db-0` via `inventory-db-headless:5432`)**, and uses health probes so zero packages are dropped during updates.
4. **The Nightly Auditor (`nightly-stock-audit`)** clocks in at `02:00` every morning (`CronJob`), reconciles inventory counts, and clocks out (`Completed`).

When you wire all six together cleanly, Kubernetes handles node crashes, rolling updates, and secret isolation automatically. When even one link in the **4 File Connection Chains** breaks, you now know exactly which `kubectl` command reveals the broken wire in under 30 seconds.

---

## Section C: Deep-Dive Textbook Walkthrough

Before we apply the complete `order-system` stack, let us review the **Week 1 Decision Matrix** and trace how a single customer order flows across every Kubernetes object we built.

### 1. Week 1 Workload Selection Matrix (CKA & Design Interviews)

| Component | Kind | Why This Kind? | Service Type & Port |
|---|---|---|---|
| `ecommerce` | `Deployment` | Stateless API; any Pod can handle any order. | `ClusterIP` (`:80 -> 8080`) |
| `cybercheck` | `Deployment` | Stateless card check; scales independently. | `ClusterIP` (`:80 -> 8081`) |
| `shipping` | `Deployment` | Stateless fulfillment; zero-downtime `maxUnavailable: 0`. | `ClusterIP` (`:80 -> 8082`) |
| `customer-db` | `StatefulSet` | Needs sticky identity (`-0`) & PVC `pg-data`. | Headless (`clusterIP: None`, `:5432`) |
| `inventory-db` | `StatefulSet` | Needs sticky identity (`-0`) & PVC `inv-data`. | Headless (`clusterIP: None`, `:5432`) |
| `nightly-stock-audit` | `CronJob` | Runs once nightly at `0 2 * * *` and exits `0`. | None (outbound client only) |

### 2. End-to-End Request Flow Inside `order-system`
Follow what happens when a customer clicks **"Place Order"**:

1. Traffic arrives at `ecommerce-svc:80`, which `kube-proxy` routes to an `ecommerce` Pod on port `8080`.
2. `ecommerce` reads `DB_HOST=customer-db-headless` from `ecommerce-config` and writes the order to `customer-db-headless:5432` (backed by `pg-data-customer-db-0` on `fast-ssd`).
3. `ecommerce` calls `http://cybercheck-svc:80` -> `cybercheck` Pod `:8081`, which reads `/etc/creds/API_KEY` from `cc-api-creds` to verify the card.
4. `ecommerce` calls `http://shipping-svc:80` -> `shipping` Pod `:8082`, which reads `INVENTORY_HOST=inventory-db-headless` from `shipping-config` and updates stock in `inventory-db-headless:5432` (backed by `inv-data-inventory-db-0`).
5. Every night at `02:00`, `nightly-stock-audit` runs a one-off Pod (`restartPolicy: OnFailure`) to verify inventory totals.

### 3. The 60-Second Triage Playbook
Whenever any part of `order-system` breaks on the CKA exam or in production, run these three commands before editing a single line of YAML:
1. `kubectl get deploy,sts,pods,svc,endpointslices -n order-system` — Spot `0/1 Ready`, `Pending`, `CrashLoopBackOff`, or `<none>` endpoints immediately.
2. `kubectl describe pod <bad-pod> -n order-system` — Read the bottom `Events:` table (missing ConfigMap/Secret, failed probe, unbound PVC, or insufficient CPU/RAM).
3. `kubectl logs <bad-pod> -n order-system --previous` — Read the exact application crash message.

<div class="callout-interview">
<strong>Hire-Ready Interview Signal:</strong> If an interviewer asks <em>"Walk me through how you would structure a multi-tier order app in Kubernetes from scratch"</em>, summarize: <em>"I isolate it in its own Namespace, assign dedicated ServiceAccounts per tier, use Deployments with readiness probes and <code>maxUnavailable: 0</code> for stateless APIs behind ClusterIP Services, use StatefulSets with Headless Services and <code>volumeClaimTemplates</code> for databases, and store credentials in Secrets mounted read-only into non-root containers."</em>
</div>

---

## Section D: Multi-File Code Walkthrough & Connection Map

Below is the complete, canonical Week 1 stack inside `labs/day-07/working/`, organized into six clean files so you can deploy and inspect the whole `order-system` at once.

### File 1: `00-namespace.yaml`
```yaml
apiVersion: v1
kind: Namespace
metadata:
  name: order-system
  labels:
    project: online-orders
```

### File 2: `01-serviceaccounts.yaml`
```yaml
apiVersion: v1
kind: ServiceAccount
metadata:
  name: ecommerce-sa
  namespace: order-system
---
apiVersion: v1
kind: ServiceAccount
metadata:
  name: cybercheck-sa
  namespace: order-system
---
apiVersion: v1
kind: ServiceAccount
metadata:
  name: shipping-sa
  namespace: order-system
```

### File 3: `02-configs-secrets.yaml`
```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: ecommerce-config
  namespace: order-system
data:
  DB_HOST: customer-db-headless
  LOG_LEVEL: info
---
apiVersion: v1
kind: ConfigMap
metadata:
  name: shipping-config
  namespace: order-system
data:
  CARRIER_MODE: express
  INVENTORY_HOST: inventory-db-headless
---
apiVersion: v1
kind: Secret
metadata:
  name: cc-api-creds
  namespace: order-system
type: Opaque
stringData:
  API_KEY: cc_live_demo_9981
---
apiVersion: v1
kind: Secret
metadata:
  name: customer-db-auth
  namespace: order-system
type: Opaque
stringData:
  POSTGRES_USER: order_admin
  POSTGRES_PASSWORD: change_me_dev_123
  POSTGRES_DB: customers
---
apiVersion: v1
kind: Secret
metadata:
  name: inventory-db-auth
  namespace: order-system
type: Opaque
stringData:
  POSTGRES_USER: inv_admin
  POSTGRES_PASSWORD: change_me_inv_456
  POSTGRES_DB: inventory
```

### File 4: `03-databases.yaml`
```yaml
apiVersion: storage.k8s.io/v1
kind: StorageClass
metadata:
  name: fast-ssd
provisioner: kubernetes.io/no-provisioner
volumeBindingMode: WaitForFirstConsumer
---
apiVersion: v1
kind: Service
metadata:
  name: customer-db-headless
  namespace: order-system
  labels:
    app: customer-db
spec:
  clusterIP: None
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
  name: customer-db
  namespace: order-system
  labels:
    app: customer-db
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
          envFrom:
            - secretRef:
                name: customer-db-auth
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
apiVersion: v1
kind: Service
metadata:
  name: inventory-db-headless
  namespace: order-system
  labels:
    app: inventory-db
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
  name: inventory-db
  namespace: order-system
  labels:
    app: inventory-db
spec:
  serviceName: inventory-db-headless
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
          envFrom:
            - secretRef:
                name: inventory-db-auth
          volumeMounts:
            - name: inv-data
              mountPath: /var/lib/postgresql/data
  volumeClaimTemplates:
    - metadata:
        name: inv-data
      spec:
        accessModes: ["ReadWriteOnce"]
        storageClassName: fast-ssd
        resources:
          requests:
            storage: 5Gi
```

### File 5: `04-services-apps.yaml`
```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: ecommerce
  namespace: order-system
  labels:
    app: ecommerce
    tier: frontend
spec:
  replicas: 2
  selector:
    matchLabels:
      app: ecommerce
  template:
    metadata:
      labels:
        app: ecommerce
        tier: frontend
    spec:
      serviceAccountName: ecommerce-sa
      containers:
        - name: ecommerce-api
          image: python:3.12-slim
          command: ["python3", "-m", "http.server", "8080"]
          ports:
            - containerPort: 8080
          envFrom:
            - configMapRef:
                name: ecommerce-config
          readinessProbe:
            httpGet:
              path: /
              port: 8080
            periodSeconds: 5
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
    - port: 80
      targetPort: 8080
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: cybercheck
  namespace: order-system
  labels:
    app: cybercheck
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
      serviceAccountName: cybercheck-sa
      automountServiceAccountToken: false
      securityContext:
        runAsNonRoot: true
        runAsUser: 10001
      containers:
        - name: cybercheck-api
          image: python:3.12-slim
          command: ["python3", "-m", "http.server", "8081"]
          ports:
            - containerPort: 8081
          volumeMounts:
            - name: cc-secret-vol
              mountPath: /etc/creds
              readOnly: true
      volumes:
        - name: cc-secret-vol
          secret:
            secretName: cc-api-creds
---
apiVersion: v1
kind: Service
metadata:
  name: cybercheck-svc
  namespace: order-system
spec:
  type: ClusterIP
  selector:
    app: cybercheck
  ports:
    - port: 80
      targetPort: 8081
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: shipping
  namespace: order-system
  labels:
    app: shipping
spec:
  replicas: 2
  strategy:
    type: RollingUpdate
    rollingUpdate:
      maxSurge: 1
      maxUnavailable: 0
  selector:
    matchLabels:
      app: shipping
  template:
    metadata:
      labels:
        app: shipping
    spec:
      serviceAccountName: shipping-sa
      containers:
        - name: shipping-api
          image: python:3.12-slim
          command: ["python3", "-m", "http.server", "8082"]
          ports:
            - containerPort: 8082
          envFrom:
            - configMapRef:
                name: shipping-config
          readinessProbe:
            httpGet:
              path: /
              port: 8082
            periodSeconds: 5
---
apiVersion: v1
kind: Service
metadata:
  name: shipping-svc
  namespace: order-system
spec:
  type: ClusterIP
  selector:
    app: shipping
  ports:
    - port: 80
      targetPort: 8082
```

### File 6: `05-nightly-audit.yaml`
```yaml
apiVersion: batch/v1
kind: CronJob
metadata:
  name: nightly-stock-audit
  namespace: order-system
spec:
  schedule: "0 2 * * *"
  concurrencyPolicy: Forbid
  jobTemplate:
    spec:
      template:
        spec:
          restartPolicy: OnFailure
          containers:
            - name: stock-auditor
              image: busybox:1.36
              command: ["sh", "-c", "echo 'Audit inventory-db-headless OK'"]
```

### Full Week 1 Online Order System Connection Map

```text
+-------------------------------------------------------------------------+
|                       NAMESPACE: order-system                           |
|                                                                         |
|  [ecommerce-svc :80] --> ecommerce (:8080, SA: ecommerce-sa)            |
|        |                   |-- ConfigMap: ecommerce-config              |
|        |                   '-- DB_HOST --> [customer-db-headless :5432] |
|        |                                     '-- customer-db-0 (pg-data)|
|        +--> [cybercheck-svc :80] --> cybercheck (:8081, SA: cybercheck) |
|        |                               '-- Secret: cc-api-creds         |
|        +--> [shipping-svc :80]   --> shipping (:8082, SA: shipping-sa)  |
|                                        |-- ConfigMap: shipping-config   |
|                                        '-- [inventory-db-headless :5432]|
|                                              '-- inventory-db-0         |
|                                                                         |
|  [CronJob: nightly-stock-audit (0 2 * * *)] --> audits inventory-db     |
+-------------------------------------------------------------------------+
```

---

## Section E: "Review the AI's Code" Audit Challenge

An AI assistant generated `labs/day-07/ai-audit-broken/order-system-broken-capstone.yaml` to wire `ecommerce`, `cybercheck`, and `shipping`. **Find 3 cross-component production bugs before reading the Answer Key.**

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: ecommerce-config
  namespace: order-system
data:
  DB_HOST: customer-db
  LOG_LEVEL: info
---
apiVersion: v1
kind: Service
metadata:
  name: cybercheck-svc
  namespace: order-system
spec:
  type: ClusterIP
  selector:
    app: cybercheck
  ports:
    - port: 80
      targetPort: 8080
---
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
      serviceAccountName: ecommerce-sa
      containers:
        - name: shipping-api
          image: python:3.12-slim
          command: ["python3", "-m", "http.server", "8082"]
          ports:
            - containerPort: 8082
```

### Audit Answer Key (3 Production Bugs Caught)

1. **Bug 1 — Wrong Database DNS Name (`DB_HOST: customer-db`):**
   - **Where:** `ConfigMap/ecommerce-config` sets `DB_HOST: customer-db` instead of `customer-db-headless`.
   - **Why it breaks production:** `customer-db` is the name of the **StatefulSet**, not the **Service**! <mark class="attn-highlight">CoreDNS creates DNS records for Services, never for StatefulSets—always use the Headless Service name</mark>, or `ecommerce` fails with `NXDOMAIN`.
   - **How to catch it fast:** Compare `DB_HOST` in `ecommerce-config` against `kubectl get svc -n order-system`.

2. **Bug 2 — `cybercheck-svc` `targetPort` Mismatch (`8080` instead of `8081`):**
   - **Where:** `Service/cybercheck-svc` forwards port `80` to `targetPort: 8080`, while `cybercheck` listens on `8081`.
   - **Why it breaks production:** Every credit card verification call from `ecommerce` to `http://cybercheck-svc:80` hits port `8080` on the `cybercheck` Pod and gets `Connection refused`.
   - **How to catch it fast:** Run `kubectl get endpointslices -n order-system -l kubernetes.io/service-name=cybercheck-svc` and check the `PORTS` column.

3. **Bug 3 — Cross-Service Identity Mix-Up (`serviceAccountName: ecommerce-sa` on `shipping`):**
   - **Where:** `Deployment/shipping` uses `serviceAccountName: ecommerce-sa` instead of `shipping-sa`.
   - **Why it breaks production:** It violates least privilege—once RBAC or cloud IAM is wired in Week 3, `shipping` will inherit `ecommerce`'s permissions (and fail any `shipping-sa`-specific policies).
   - **How to catch it fast:** Audit all Pods in `order-system` with `kubectl get pods -n order-system -o custom-columns=NAME:.metadata.name,SA:.spec.serviceAccountName`.

---

## Section F: CKA Exam Speed & Inspection Toolkit

| Goal | Command |
|---|---|
| Inspect the entire `order-system` namespace at once | `kubectl get sa,cm,secret,deploy,sts,ds,cronjob,svc,pvc -n order-system` |
| Audit ServiceAccounts assigned to every Pod | `kubectl get pods -n order-system -o custom-columns=POD:.metadata.name,SA:.spec.serviceAccountName` |
| Check all `EndpointSlices` in `order-system` | `kubectl get endpointslices -n order-system` |
| Sort all cluster events in `order-system` by time | `kubectl get events -n order-system --sort-by=.lastTimestamp` |
| Test internal Service DNS from a temporary Pod | `kubectl run dns-test -n order-system --rm -it --restart=Never --image=busybox:1.36 -- nslookup cybercheck-svc` |
| Test HTTP connectivity between Services | `kubectl run curl-test -n order-system --rm -it --restart=Never --image=curlimages/curl -- curl -I http://ecommerce-svc` |

---

## Section G: End-of-Day CKA Practice Exam Questions (2 Tasks)

Complete both timed capstone tasks inside `order-system` before checking the solutions.

### Task 1: Full-Stack Deployment & Cross-Service Connectivity Check (Target: 10 Minutes)
- **Namespace:** `order-system`.
- **Requirements:**
  1. Deploy the stateless application tier from `labs/day-07/working/00-namespace.yaml`, `01-serviceaccounts.yaml`, `02-configs-secrets.yaml`, `04-services-apps.yaml`, and `05-nightly-audit.yaml`.
     > *Why `03-databases.yaml` is skipped here:* `03-databases.yaml` uses `provisioner: kubernetes.io/no-provisioner` (`WaitForFirstConsumer`) with no pre-created `PersistentVolume`, so database Pods would stay `Pending` on clusters without a dynamic `fast-ssd` CSI driver. To test `03-databases.yaml` cleanly on `kind`/`minikube`/`k3s`, swap `storageClassName: fast-ssd` to your cluster's default dynamic StorageClass (e.g., `standard` or `local-path`) and set `PGDATA: /var/lib/postgresql/data/pgdata`.
  2. Verify that `ecommerce`, `cybercheck`, and `shipping` each show `2/2` Ready Pods and their respective `EndpointSlices` list 2 endpoints on ports `8080`, `8081`, and `8082`.
  3. Run a one-off test Pod (`restartPolicy: Never`, `--rm`) to curl `http://ecommerce-svc`, `http://cybercheck-svc`, and `http://shipping-svc`, saving the HTTP status lines to `/tmp/capstone-http.txt`.

### Task 2: Live Capstone Audit & Remediation (Target: 8 Minutes)
- **Namespace:** `order-system`.
- **Setup:** Apply `labs/day-07/ai-audit-broken/order-system-broken-capstone.yaml`.
- **Requirements:**
  1. Fix `ecommerce-config` so `DB_HOST` points to `customer-db-headless`, and <mark class="attn-highlight">restart `deploy/ecommerce` so running Pods pick up the new env var</mark> (ConfigMap env vars never auto-reload).
  2. Fix `cybercheck-svc` so `targetPort` is `8081`.
  3. Fix `deploy/shipping` so `serviceAccountName` is `shipping-sa` and verify `kubectl get pods -n order-system -l app=shipping -o jsonpath='{.items[0].spec.serviceAccountName}'` prints `shipping-sa`.

---

### Solution & Verification

<div class="callout-solution">
<strong>Task 1 Solution & Verification:</strong>

```bash
# 1. Apply namespace, SAs, configs/secrets, apps, and CronJob
kubectl apply -f labs/day-07/working/00-namespace.yaml
kubectl apply -f labs/day-07/working/01-serviceaccounts.yaml
kubectl apply -f labs/day-07/working/02-configs-secrets.yaml
kubectl apply -f labs/day-07/working/04-services-apps.yaml
kubectl apply -f labs/day-07/working/05-nightly-audit.yaml

# 2. Wait for all 3 Deployments and verify EndpointSlices
kubectl rollout status deploy/ecommerce -n order-system
kubectl rollout status deploy/cybercheck -n order-system
kubectl rollout status deploy/shipping -n order-system
kubectl get endpointslices -n order-system

# 3. Verify HTTP connectivity to all 3 Services
kubectl run curl-test -n order-system --rm -i --restart=Never \
  --image=curlimages/curl -- sh -c \
  "for s in ecommerce-svc cybercheck-svc shipping-svc; do
     curl -sI http://\$s | head -n1
   done" > /tmp/capstone-http.txt
cat /tmp/capstone-http.txt
```
</div>

<div class="callout-solution">
<strong>Task 2 Solution & Verification:</strong>

```bash
# 1. Fix ecommerce-config DB_HOST and restart ecommerce Pods
kubectl patch cm ecommerce-config -n order-system \
  --type=merge -p '{"data":{"DB_HOST":"customer-db-headless"}}'
kubectl rollout restart deploy/ecommerce -n order-system
kubectl rollout status deploy/ecommerce -n order-system

# 2. Fix cybercheck-svc targetPort -> 8081
kubectl patch svc cybercheck-svc -n order-system --type='json' \
  -p='[{"op":"replace","path":"/spec/ports/0/targetPort","value":8081}]'

# 3. Fix shipping serviceAccountName -> shipping-sa
kubectl patch deploy shipping -n order-system --type='json' \
  -p='[{"op":"replace","path":"/spec/template/spec/serviceAccountName",
        "value":"shipping-sa"}]'
kubectl rollout status deploy/shipping -n order-system

# Verify SA
kubectl get pods -n order-system -l app=shipping \
  -o jsonpath='{.items[0].spec.serviceAccountName}{"\n"}'
```
</div>
