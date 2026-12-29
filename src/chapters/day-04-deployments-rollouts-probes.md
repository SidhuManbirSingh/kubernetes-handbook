# Day 4: Deployments, ReplicaSets, Rolling Updates & Health Probes

**CKA Exam Domain:** Workloads & Scheduling (15%)  
**Online Order System Focus:** Deploying `shipping` ("Ship Order") with zero-downtime rolling updates, instant rollbacks, and health probes inside `order-system`.

---

## Section A: Before You Read — Plain-English Keywords

Before we roll out new versions of our `shipping` service, let us define every new term in plain English.

| Keyword | Plain-English Meaning |
|---|---|
| **ReplicaSet** | A controller that makes sure a specific number of identical Pod copies are running at all times. You rarely create it directly; Deployments manage it for you. |
| **Deployment** | A high-level manager that creates and updates ReplicaSets so you can release new app versions smoothly and roll back if something breaks. |
| **Rolling Update** | The default update strategy (`RollingUpdate`). It replaces old Pods with new Pods a few at a time so your service never goes completely offline. |
| **Recreate Strategy** | An update strategy that kills *all* old Pods before starting *any* new Pods. Causes downtime; only used when two versions cannot run at once. |
| **maxSurge** | The maximum number (or percentage) of extra Pods allowed *above* your desired `replicas` count during a rolling update. |
| **maxUnavailable** | The maximum number (or percentage) of Pods allowed to be down or unready during a rolling update. |
| **Rollout & Rollback** | A **rollout** is the process of releasing a new Deployment revision. A **rollback** (`kubectl rollout undo`) switches back to a previous ReplicaSet. |
| **startupProbe** | A health check that runs only when a container first boots, giving slow-starting apps extra time before liveness checks begin. |
| **readinessProbe** | A health check that asks: *"Is this Pod ready to accept customer traffic right now?"* Failing it removes the Pod from `EndpointSlices`. |
| **livenessProbe** | A health check that asks: *"Is this container still alive or frozen?"* Failing it tells `kubelet` to kill and restart the container. |

---

## Section B: The Big Picture & Everyday Analogy

Imagine you run our **Shipping** ("Ship Order") service during a holiday sale. You need to upgrade `shipping` from `v1` to `v2` without dropping a single customer package.

If you just deleted all `v1` Pods and started `v2` Pods, your checkout page would throw errors for 30 seconds. Even worse, what if `v2` has a bug and freezes after 10 seconds?

Picture **replacing the tires on a moving team of delivery vans—or swapping cashiers at a busy store**:

1. **The Deployment is the Store Manager; ReplicaSets are Shift Rosters.** Roster #1 (`shipping-rs-v1`) has 3 cashiers working. When `v2` arrives, the Store Manager does not fire Roster #1 all at once. Instead, they open Roster #2 (`shipping-rs-v2`) and bring in one `v2` cashier at a time.
2. **The `readinessProbe` is the "Open Lane" Light.** A new cashier (`v2` Pod) might be standing at the register, but they are still booting up the barcode scanner. Until their `readinessProbe` passes, the "Open Lane" light stays off (`EndpointSlice` excludes them), so no customers are sent to that lane.
3. **The `livenessProbe` is the Manager Checking for a Frozen Register.** If a cashier's register completely locks up, customers wait forever. The `livenessProbe` notices the freeze and restarts that register automatically.
4. **The `startupProbe` is the Morning Warm-Up Grace Period.** If a heavy Java or Python app takes 45 seconds to load shipping rate tables, `startupProbe` protects it from being killed prematurely by `livenessProbe`.
5. **Rollback (`rollout undo`) is Keeping Roster #1 on Standby.** Because the Deployment keeps old ReplicaSets (`revisionHistoryLimit: 10`) scaled to `0`, if `v2` breaks, the manager can scale Roster #1 back up in seconds.

---

## Section C: Deep-Dive Textbook Walkthrough

Let us look under the hood at how Deployments, ReplicaSets, and the three health probes work together during a release of `shipping`.

### 1. How a Deployment Manages ReplicaSets
When you apply `02-shipping-deploy.yaml` with `replicas: 3`, Kubernetes creates:
- **1 Deployment** (`shipping`)
- **1 ReplicaSet** (`shipping-<hash1>`) with `replicas: 3`
- **3 Pods** (`shipping-<hash1>-xxxxx`)

When you change the container image (for example, `kubectl set image deploy/shipping shipping-api=nginx:1.27-alpine -n order-system`), the Deployment Controller hashes the new `spec.template` and creates **a second ReplicaSet** (`shipping-<hash2>`).

It then uses your `spec.strategy.rollingUpdate` settings:
- **`maxSurge: 1`:** With `replicas: 3`, Kubernetes can temporarily run up to `3 + 1 = 4` total Pods during the update.
- **`maxUnavailable: 0`:** Kubernetes **cannot** scale down `shipping-<hash1>` until a new Pod in `shipping-<hash2>` passes its **`readinessProbe`**.

This combination (`maxSurge: 1`, `maxUnavailable: 0`) guarantees **zero-downtime rollouts**: you always have at least 3 healthy, ready Pods serving `shipping-svc`.

### 2. Choosing the Right Probe (`startup` vs `readiness` vs `liveness`)
All three probes support the same three check mechanisms:
- **`httpGet`:** Sends an HTTP `GET` request to `path` and `port`. Any `200–399` status code passes.
- **`tcpSocket`:** Opens a TCP connection to `port`. Passes if the port accepts the connection.
- **`exec`:** Runs a command inside the container. Passes if exit code is `0`. For example, checking a local health file or database utility:

```yaml
readinessProbe:
  exec:
    command: ["sh", "-c", "test -f /tmp/healthy"]
  periodSeconds: 5
```

Knowing **which probe to use when** is a classic CKA and interview topic:

| Probe | What Happens on Failure? | Best Use Case |
|---|---|---|
| **`startupProbe`** | Container is killed and restarted. Disables `livenessProbe` & `readinessProbe` until it passes once. | Legacy or slow-booting apps that take 30–120s to warm up. |
| **`readinessProbe`** | Pod stays `Running`, **NOT killed**, but `Ready` becomes `False` (`0/1`) and IP is removed from `EndpointSlices`. | App is still booting, loading cache, or temporarily overloaded / lost DB connection. |
| **`livenessProbe`** | `kubelet` kills the container and restarts it (`Restart` count increases). | App is deadlocked (process is running, but HTTP handler hangs forever). |

**Critical rule:** <mark class="attn-highlight">Never point a `livenessProbe` at a downstream database check</mark>! If `inventory-db` goes down for 10 seconds and `shipping`'s `livenessProbe` checks `inventory-db`, `kubelet` will restart every `shipping` Pod in a loop, making the outage worse. Use `readinessProbe` for dependency checks, or keep `livenessProbe` focused on the local process health.

### 3. Tuning Probe Timing Fields
Every probe has five timing knobs:
- `initialDelaySeconds`: Wait this many seconds after container start before the first check (default `0`).
- `periodSeconds`: Run the check every N seconds (default `10`).
- `timeoutSeconds`: Fail if the app does not reply within N seconds (default `1`).
- `successThreshold`: Consecutive passes needed to count as healthy (default `1`).
- `failureThreshold`: Consecutive failures allowed before taking action (default `3`).

### 4. Pausing, Inspecting, and Rolling Back
If you have multiple edits to make (like changing both an image and a ConfigMap), you can run `kubectl rollout pause deploy/shipping -n order-system`, make your edits, and run `kubectl rollout resume deploy/shipping -n order-system` so Kubernetes triggers only **one** rollout instead of two.

If a rollout goes bad, `kubectl rollout undo deploy/shipping -n order-system` immediately scales the previous ReplicaSet back up—and you can jump to a specific revision with `--to-revision=2` as long as `revisionHistoryLimit` (default `10`) kept it. To populate the `CHANGE-CAUSE` column shown in `kubectl rollout history` (without the deprecated `--record` flag), annotate the Deployment after updating: `kubectl annotate deploy/shipping -n order-system kubernetes.io/change-cause="Upgrade shipping to v2"`.

<div class="callout-interview">
<strong>Hire-Ready Interview Signal:</strong> If an interviewer asks <em>"What is the difference between a <code>readinessProbe</code> and a <code>livenessProbe</code>?"</em>, answer: <em>"A failing <code>readinessProbe</code> removes the Pod IP from Service <code>EndpointSlices</code> without restarting the container, while a failing <code>livenessProbe</code> tells <code>kubelet</code> to kill and restart the container. We pair <code>maxUnavailable: 0</code> with a <code>readinessProbe</code> so bad releases halt before taking down healthy Pods."</em>
</div>

---

## Section D: Multi-File Code Walkthrough & Connection Map

Let us inspect the four working YAML files for `shipping` ("Ship Order") inside `labs/day-04/working/`.

### File 1: `00-shipping-sa.yaml`
```yaml
apiVersion: v1
kind: ServiceAccount
metadata:
  name: shipping-sa           # [CHAIN 4] Linked by Deployment spec
  namespace: order-system
  labels:
    app: shipping
```

### File 2: `01-shipping-config.yaml`
```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: shipping-config       # [CHAIN 2] Linked by Deployment envFrom
  namespace: order-system
  labels:
    app: shipping
data:
  CARRIER_MODE: express
  INVENTORY_HOST: inventory-db-headless
```

### File 3: `02-shipping-deploy.yaml`
```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: shipping
  namespace: order-system
  labels:
    app: shipping
spec:
  replicas: 3
  revisionHistoryLimit: 5     # Keep last 5 ReplicaSets for fast rollback
  strategy:
    type: RollingUpdate
    rollingUpdate:
      maxSurge: 1             # Allow 4 Pods briefly during rollout
      maxUnavailable: 0       # Never drop below 3 Ready Pods
  selector:
    matchLabels:
      app: shipping           # [CHAIN 4] Matches template.metadata.labels
  template:
    metadata:
      labels:
        app: shipping         # [CHAIN 1 & 4] Matched by Service & Deploy
    spec:
      serviceAccountName: shipping-sa  # [CHAIN 4] Matches 00-shipping-sa
      containers:
        - name: shipping-api
          image: python:3.12-slim
          command: ["python3", "-m", "http.server", "8082"]
          ports:
            - name: http
              containerPort: 8082      # [CHAIN 1] Matches probes & targetPort
          envFrom:
            - configMapRef:
                name: shipping-config  # [CHAIN 2] Matches 01-shipping-config
          startupProbe:
            httpGet:
              path: /
              port: 8082               # [CHAIN 1] Must match containerPort
            periodSeconds: 5
            failureThreshold: 6        # Up to 30s to finish booting
          readinessProbe:
            httpGet:
              path: /
              port: 8082
            periodSeconds: 5
            failureThreshold: 2        # 2 fails -> removed from EndpointSlice
          livenessProbe:
            httpGet:
              path: /
              port: 8082
            periodSeconds: 10
            failureThreshold: 3        # 3 fails -> kubelet restarts container
          resources:
            requests:
              cpu: "100m"
              memory: "128Mi"
            limits:
              cpu: "250m"
              memory: "256Mi"
```

### File 4: `03-shipping-svc.yaml`
```yaml
apiVersion: v1
kind: Service
metadata:
  name: shipping-svc
  namespace: order-system
  labels:
    app: shipping
spec:
  type: ClusterIP
  selector:
    app: shipping             # [CHAIN 1] Matches Pod template labels
  ports:
    - name: http
      port: 80                # Callers dial http://shipping-svc:80
      targetPort: 8082        # [CHAIN 1] Matches containerPort: 8082
```

### Rollout & Probe Connection Map

```text
[02-shipping-deploy.yaml: Deployment shipping (replicas: 3)]
  |-- strategy: RollingUpdate (maxSurge: 1, maxUnavailable: 0)
  |-- manages ReplicaSet: shipping-<rev-hash>
  |     |-- Pod shipping-api (:8082)
  |     |     |-- 1. startupProbe (httpGet :8082)  --> unlocks readiness/liveness
  |     |     |-- 2. readinessProbe (httpGet :8082)--> gates EndpointSlice!
  |     |     |-- 3. livenessProbe (httpGet :8082) --> restarts frozen container
  |     |     '-- envFrom: shipping-config (01-shipping-config.yaml)
  |     '-- serviceAccountName: shipping-sa (00-shipping-sa.yaml)
  |
  v (only Ready Pods enter EndpointSlice)
[03-shipping-svc.yaml: shipping-svc :80 -> targetPort 8082]
```

---

## Section E: "Review the AI's Code" Audit Challenge

An AI assistant generated `labs/day-04/ai-audit-broken/shipping-ai-pr.yaml` for a zero-downtime `shipping` deployment. **Find 3 subtle production bugs before reading the Answer Key.**

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: shipping
  namespace: order-system
spec:
  replicas: 3
  strategy:
    type: RollingUpdate
    rollingUpdate:
      maxSurge: 0
      maxUnavailable: 100%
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
          command: ["sh", "-c", "sleep 8 && python3 -m http.server 8082"]
          ports:
            - containerPort: 8082
          readinessProbe:
            httpGet:
              path: /
              port: 8080
            periodSeconds: 5
          livenessProbe:
            httpGet:
              path: /
              port: 8082
            initialDelaySeconds: 1
            periodSeconds: 2
            failureThreshold: 1
```

### Audit Answer Key (3 Production Bugs Caught)

1. **Bug 1 — Total Downtime Strategy (`maxUnavailable: 100%`):**
   - **Where:** `spec.strategy.rollingUpdate.maxUnavailable: 100%` with `maxSurge: 0`.
   - **Why it breaks production:** <mark class="attn-highlight">`maxUnavailable: 100%` with `maxSurge: 0` turns a rolling update into a full outage</mark>—Kubernetes immediately terminates all 3 healthy `shipping` Pods before creating the new ones.
   - **How to catch it fast:** Always verify `maxUnavailable` is `0` (or a small number like `1`) and `maxSurge` is at least `1` when zero downtime is required.

2. **Bug 2 — `readinessProbe` Targets Wrong Port (`8080` instead of `8082`):**
   - **Where:** `readinessProbe.httpGet.port: 8080`, while `shipping-api` listens on `8082`.
   - **Why it breaks production:** The Pod runs, but the readiness probe gets `Connection refused` on port `8080` forever. Every Pod stays `0/1 Ready`, and `shipping-svc` has **zero endpoints**.
   - **How to catch it fast:** Run `kubectl describe pod <pod> -n order-system` and look under `Events` for `Readiness probe failed: dial tcp ...:8080: connect: connection refused`.

3. **Bug 3 — Aggressive `livenessProbe` Causes Endless `CrashLoopBackOff`:**
   - **Where:** The container takes 8 seconds to boot (`sleep 8`), but `livenessProbe` starts after `1s` (`initialDelaySeconds: 1`) and has `failureThreshold: 1`. With `timeoutSeconds: 1` (default), it kills the container on the very first failure at ~1–2 seconds—before `periodSeconds: 2` even repeats.
   - **Why it breaks production:** `kubelet` kills the container ~6 seconds before it can even finish booting, trapping `shipping` in `CrashLoopBackOff` forever.
   - **How to catch it fast:** Add a `startupProbe` (or raise `initialDelaySeconds` / `failureThreshold`), and inspect `kubectl describe pod` for `Liveness probe failed` + `Killing container`.

---

## Section F: CKA Exam Speed & Inspection Toolkit

| Goal | Command |
|---|---|
| Watch a rolling update live | `kubectl rollout status deploy/shipping -n order-system` |
| View rollout revision history | `kubectl rollout history deploy/shipping -n order-system` |
| Inspect a specific revision's template | `kubectl rollout history deploy/shipping -n order-system --revision=2` |
| Update a container image imperatively | `kubectl set image deploy/shipping shipping-api=nginx:1.27-alpine -n order-system` |
| Roll back immediately to previous version | `kubectl rollout undo deploy/shipping -n order-system` |
| Roll back to a specific revision number | `kubectl rollout undo deploy/shipping -n order-system --to-revision=1` |
| Scale a Deployment imperatively | `kubectl scale deploy/shipping -n order-system --replicas=5` |
| Pause / Resume a rollout | `kubectl rollout pause deploy/shipping -n order-system` |
| Restart all Pods cleanly (new ReplicaSet) | `kubectl rollout restart deploy/shipping -n order-system` |
| Check probe failures on a Pod | `kubectl describe pod <pod> -n order-system \| grep -iE "probe\|unhealthy"` |

---

## Section G: End-of-Day CKA Practice Exam Questions (2 Tasks)

Complete both tasks inside `order-system` before checking the solutions.

### Task 1: Rolling Update, Pause/Resume & Rollback Drill (Target: 8 Minutes)
- **Namespace:** `order-system`.
- **Prerequisites:** Apply `labs/day-04/working/` so `shipping` is running with `3` replicas.
- **Requirements:**
  1. Record the current revision count of Deployment `shipping` using `kubectl rollout history`.
  2. Update `shipping-api` image to a broken tag `python:3.99-nonexistent` (or `busybox:does-not-exist`) and observe how `maxUnavailable: 0` protects your 3 existing Ready Pods.
  3. Roll back `shipping` to the previous working revision and verify `3/3` Pods are Ready.
  4. Scale `shipping` to `4` replicas and save the current ReplicaSet names in `order-system` to `/tmp/shipping-rs.txt`.

### Task 2: Add a `readinessProbe` & `livenessProbe` to Fix a Broken Deployment (Target: 7 Minutes)
- **Namespace:** `order-system`.
- **Requirements:**
  1. Create a Deployment named `label-printer` with `2` replicas using image `nginx:1.27-alpine` on container port `80`.
  2. Configure a `readinessProbe` (`httpGet` path `/` on port `80`, `periodSeconds: 5`) and a `livenessProbe` (`tcpSocket` on port `80`, `initialDelaySeconds: 5`, `periodSeconds: 10`).
  3. Verify both Pods reach `1/1 Running` with zero restarts.

---

### Solution & Verification

<div class="callout-solution">
<strong>Task 1 Solution & Verification:</strong>

```bash
# 1. Apply working manifests & check initial rollout history
kubectl apply -f labs/day-04/working/
kubectl rollout status deploy/shipping -n order-system
kubectl rollout history deploy/shipping -n order-system

# 2. Trigger a bad image update and watch maxUnavailable: 0 protect traffic
kubectl set image deploy/shipping shipping-api=python:3.99-nonexistent -n order-system
kubectl get pods -n order-system -l app=shipping
# Expected: 3 old Pods remain 1/1 Running; only 1 new Pod is stuck in ImagePullBackOff!

# 3. Roll back immediately and verify 3/3 Ready
kubectl rollout undo deploy/shipping -n order-system
kubectl rollout status deploy/shipping -n order-system

# 4. Scale to 4 and save ReplicaSet names
kubectl scale deploy/shipping -n order-system --replicas=4
kubectl get rs -n order-system -l app=shipping --no-headers \
  -o custom-columns=NAME:.metadata.name > /tmp/shipping-rs.txt
cat /tmp/shipping-rs.txt
```
</div>

<div class="callout-solution">
<strong>Task 2 Solution & Verification:</strong>

```bash
cat <<'EOF' | kubectl apply -f -
apiVersion: apps/v1
kind: Deployment
metadata:
  name: label-printer
  namespace: order-system
spec:
  replicas: 2
  selector:
    matchLabels:
      app: label-printer
  template:
    metadata:
      labels:
        app: label-printer
    spec:
      containers:
        - name: nginx
          image: nginx:1.27-alpine
          ports:
            - containerPort: 80
          readinessProbe:
            httpGet:
              path: /
              port: 80
            periodSeconds: 5
          livenessProbe:
            tcpSocket:
              port: 80
            initialDelaySeconds: 5
            periodSeconds: 10
EOF

kubectl rollout status deploy/label-printer -n order-system
kubectl get pods -n order-system -l app=label-printer
```
</div>
