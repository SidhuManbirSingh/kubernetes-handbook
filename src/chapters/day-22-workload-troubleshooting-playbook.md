# Day 22: Workload Troubleshooting Playbook — Pending, ImagePullBackOff, CrashLoopBackOff & OOMKilled

**CKA Exam Domain:** Troubleshooting (30% of Exam)  
**Online Order System Focus:** Diagnosing and fixing `OOMKilled` (Exit Code 137) on `ecommerce`, `ImagePullBackOff` on `shipping`, and `CreateContainerConfigError` / `Pending` states inside `order-system`.

---

## Section A: Before You Read — Plain-English Keywords

Before we open our troubleshooting toolbox, let us define every Pod failure state and Linux exit code in plain English.

| Keyword | Plain-English Meaning |
|---|---|
| **Pending** | The Pod is sitting in the waiting room. `kube-scheduler` has not placed it onto a Worker Node yet—usually because no Node has enough CPU, memory, or matching labels/taints. |
| **ImagePullBackOff** | The Worker Node tried to download the container image, failed (wrong tag, typo, or missing registry password), and is now waiting longer and longer between retries. |
| **ErrImagePull** | The very first image download failure message you see right before Kubernetes switches to `ImagePullBackOff`. |
| **CreateContainerConfigError** | `kubelet` could not even build the container's startup config—almost always because a referenced `ConfigMap` or `Secret` (like `cc-api-creds`) is missing. |
| **CrashLoopBackOff** | The container starts, runs for a moment, and immediately crashes. Kubernetes restarts it, it crashes again, and Kubernetes waits (10s, 20s, 40s...) before trying again. |
| **Exit Code 0** | The process finished normally with no errors. Good for a one-off `Job`, bad for a web server that should stay running forever. |
| **Exit Code 1** | General application error—for example, a bad command-line flag, missing config file, or syntax error in startup code. |
| **Exit Code 137 (OOMKilled)** | The Linux kernel's Out-Of-Memory (OOM) killer forcibly shot the process (`128 + 9 = 137`, `SIGKILL`) because it used more RAM than its `resources.limits.memory`. |
| **Exit Code 143** | Graceful shutdown (`128 + 15 = 143`, `SIGTERM`). Kubernetes asked the container to stop nicely, and it did. |
| **Init:CrashLoopBackOff** | An `initContainer` (a startup helper that must finish before the main app starts) keeps failing—so the main container never even launches. |
| **kubectl debug** | Attaches a temporary **ephemeral debug container** (such as `busybox` or `nicolaka/netshoot`) to a running or minimal/distroless Pod that lacks `sh` or `curl`. |
| **kubectl describe pod** | Your #1 diagnostic command for `Pending`, `ImagePullBackOff`, and `OOMKilled`. It shows the **Events** timeline at the bottom. |
| **kubectl logs --previous** | Reads the logs from the *crashed* container that just died, rather than the brand-new container currently restarting. |
| **Back-off timer** | An exponential delay (10s, 20s, 40s, up to 5 minutes) so a broken Pod does not hammer your Node CPU or container registry in an infinite tight loop. |

---

## Section B: The Big Picture & Everyday Analogy

When a Pod refuses to go `Running (1/1 Ready)`, beginners often panic and start deleting Deployments or guessing random YAML edits. Experienced Kubernetes engineers never guess—they follow a **repeatable 4-step triage order** from the outside in.

Think of launching a Pod like **opening a new food truck in a busy city**:

1. **`Pending` = No parking spot available.** The food truck (`Pod`) is ready to roll, but the city dispatcher (`kube-scheduler`) cannot find a curb (`Worker Node`) with enough space (`cpu`/`memory` requests) or the right permit (`taints`, `nodeSelector`, or `PersistentVolumeClaim` binding).
2. **`ImagePullBackOff` = The truck's recipe book failed to download.** The truck parked on a Node, and the local manager (`kubelet`) went to the warehouse (`container registry`) to fetch the ingredients (`image`). Either the recipe name has a typo (`ngnix:1.27` instead of `nginx:1.27`), the tag does not exist, or the warehouse gate is locked (`imagePullSecrets` missing).
3. **`CreateContainerConfigError` = Missing kitchen keys.** The ingredients arrived, but the chef cannot turn on the stove because the locked spice box (`Secret` `cc-api-creds`) or recipe card (`ConfigMap`) does not exist in that kitchen (`order-system` namespace).
4. **`CrashLoopBackOff` / `OOMKilled` = The truck opens, then catches fire.** The container actually started! Either the chef tripped over a bad startup command (`Exit Code 1`), failed a `livenessProbe` and got restarted, or tried to cook a 10-course banquet on a tiny 32Mi camp stove (`limits.memory: 32Mi`), causing the fire marshal (Linux OOM killer) to shut it down with **Exit Code 137 (`OOMKilled`)**.

In our **Online Order System**, if `ecommerce` gets `OOMKilled` during a flash sale, `shipping` hits `ImagePullBackOff` after a bad deploy, and `cybercheck` stalls on `CreateContainerConfigError`, customers cannot place orders. Mastering this exact triage sequence lets you pinpoint the root cause in under 60 seconds—both in production and on the CKA exam.

---

## Section C: Deep-Dive Textbook Walkthrough

Every workload failure in Kubernetes leaves a clear trail across **Status**, **Events**, **Exit Codes**, and **Logs**. Let us walk through each failure mode and the exact signals that expose it.

### 1. Triage Order: Status -> Describe Events -> Previous Logs
Never run `kubectl logs` on a `Pending` or `ImagePullBackOff` Pod—there is no running container yet, so `logs` returns nothing useful! Instead, follow this decision tree:

1. Run `kubectl get pods -n order-system` to read the `STATUS` and `RESTARTS` columns.
2. If `STATUS` is `Pending`, `ImagePullBackOff`, `ErrImagePull`, or `CreateContainerConfigError`: run `kubectl describe pod <pod> -n order-system` and read the **Events** table at the bottom.
3. If `STATUS` is `CrashLoopBackOff` or `OOMKilled` (with `RESTARTS > 0`): run **both** `kubectl describe pod <pod> -n order-system` (to check `Last State` and `Exit Code`) **and** `kubectl logs <pod> -n order-system --previous` (to read the last words before the crash).

### 2. Diagnosing `Pending` Pods
A Pod stays `Pending` when `kube-scheduler` cannot bind it to any Node. Common causes shown in `kubectl describe pod` Events (`FailedScheduling`):
- **Insufficient CPU or Memory:** `0/3 nodes are available: 3 Insufficient memory.` Fix: lower `resources.requests`, scale down unused Pods, or add Nodes.
- **Unbound PVC:** `0/3 nodes are available: pod has unbound immediate PersistentVolumeClaims.` Fix: check `kubectl get pvc -n order-system` and fix the `StorageClass` or `PV`.
- **Taints or Node Selectors:** `0/3 nodes are available: 1 node(s) had untolerated taint, 2 node(s) didn't match Pod's node affinity/selector.` Fix: add a `toleration` or fix `nodeSelector`.

### 3. Diagnosing `ImagePullBackOff` and `ErrImagePull`
When `kubelet` cannot fetch the image from a registry (Docker Hub, GHCR, ECR, or private registry), `kubectl describe pod` shows `Failed to pull image "..."`:
- **Typo in image name or tag:** e.g., `nginx:1.99-nonexistent` returns `manifest unknown` or `not found`.
- **Private registry authentication failure:** Returns `unauthorized: authentication required` or `pull access denied`. Fix: create a `docker-registry` Secret and reference it via `spec.imagePullSecrets`.
- **Wrong `imagePullPolicy`:** If a local test image is loaded on the Node with `imagePullPolicy: Always`, `kubelet` still tries to reach the internet and fails. Setting `IfNotPresent` fixes local images.

### 4. Diagnosing `CreateContainerConfigError`
This error happens **before** the container starts, when `kubelet` resolves `envFrom`, `env.valueFrom`, or `volumes`:
- Missing `Secret` (for example, `cybercheck` asks for `cc-api-creds`, but the Secret was never created in `order-system` or has a typo).
- Missing key inside an existing `Secret` or `ConfigMap` (`couldn't find key API_KEY in Secret order-system/cc-api-creds`).
- Fix: create the missing Secret/ConfigMap in the **exact same namespace** (`order-system`) or mark it `optional: true` if appropriate.

### 5. Diagnosing `CrashLoopBackOff` and `OOMKilled` (Exit Code 137)
When a container starts and dies repeatedly, check `Last State` inside `kubectl describe pod`:

```text
Last State:     Terminated
  Reason:       OOMKilled
  Exit Code:    137
```

Why does `OOMKilled` happen? Every container with `resources.limits.memory` gets a Linux cgroup memory ceiling. If `ecommerce` tries to allocate 96Mi of RAM while `limits.memory` is `32Mi`, the Linux kernel immediately kills the process with `SIGKILL` (`128 + 9 = 137`). Even if the Node still has 16 GiB of free RAM, the **container limit** triggers the kill!

If `Exit Code` is `1` (Reason: `Error`), the app itself crashed—for example, a bad `command`/`args` script, missing database connection to `customer-db:5432`, or bad config file. That is when `kubectl logs <pod> -n order-system --previous` reveals the exact error message.

### 6. Diagnosing `Init:CrashLoopBackOff` and Failing Health Probes
Two common CKA exam traps look like healthy or stalled Pods until you inspect the exact container and Events:
- **`Init:CrashLoopBackOff`:** Every `initContainer` must exit with `0` before the main application container starts. If `shipping` stays in `Init:CrashLoopBackOff` (for example, a `wait-for-db` init container polling a misspelled Service name `inventory-db-typo`), regular `kubectl logs <pod>` fails or asks for a container name. Always specify `-c <init-container-name>` (and `--previous` if it already restarted):
  ```bash
  kubectl logs <pod> -n order-system -c wait-for-db --previous
  ```
- **Failing Startup, Readiness, and Liveness Probes:**
  - **Failing `readinessProbe`:** The Pod stays `Running` with `0/1 READY` and **0 restarts**. `kubectl describe pod` shows `Warning Unhealthy Readiness probe failed`, and Kubernetes removes the Pod IP from `EndpointSlices` (<mark class="attn-highlight">0/1 READY with 0 restarts = failing readinessProbe</mark>, causing Service outages).
  - **Failing `livenessProbe` or `startupProbe`:** `kubelet` kills and restarts the container repeatedly (`RESTARTS` climbs, `Exit Code: 137` or `143`, Events show `Killing Container ... failed liveness probe`). Check whether the probe port/path matches the container (`8080` vs. `80`) or whether a slow-booting app needs a `startupProbe` (or larger `initialDelaySeconds`).

### 7. Debugging Minimal / Distroless Containers with `kubectl debug`
Modern production images (like Google **distroless** or scratch-based Go binaries) intentionally ship **without** `sh`, `bash`, `curl`, or `nslookup` for security. Running `kubectl exec -it <pod> -- sh` fails with `executable file not found in $PATH`.

Use **`kubectl debug`** to inject a temporary **ephemeral container** into the running Pod's network and process namespace without restarting the Pod:

```bash
# Attach busybox to a running minimal container and share its process namespace
kubectl debug -it <pod-name> -n order-system \
  --image=busybox:1.36 --target=ecommerce-api

# If the Pod is in CrashLoopBackOff, clone it with a safe shell command to inspect files
kubectl debug <pod-name> -n order-system -it \
  --copy-to=ecommerce-debug --container=ecommerce-api -- sh
```

With `--target=ecommerce-api`, you can run `ps aux`, `ss -tulpn`, `wget`, or `nslookup` from inside the exact same network stack and filesystem view as `ecommerce-api`!

<div class="callout-interview">
<strong>Hire-Ready Interview Signal:</strong> If an interviewer asks <em>"Your Pod is in CrashLoopBackOff, and <code>kubectl logs</code> shows nothing or looks healthy—what do you check next?"</em>, answer: First run <code>kubectl logs --previous</code> to see the logs of the terminated container instance, and run <code>kubectl describe pod</code> to inspect <code>Last State.Reason</code> and <code>Exit Code</code>. If you see <code>OOMKilled (Exit Code 137)</code>, the Linux kernel killed the process before the app could even log an error, so you must raise <code>resources.limits.memory</code> or fix the app's memory leak.
</div>

---

## Section D: Multi-File Code Walkthrough & Connection Map

Let us inspect the **healthy** baseline manifests in `labs/day-22/working/` for `order-system`—showing proper Secret wiring, valid image tags, and safe memory limits so none of our workloads crash.

### File 1: `00-namespace.yaml`
```yaml
apiVersion: v1
kind: Namespace
metadata:
  name: order-system                     # [LINK A] Shared workload namespace
```

### File 2: `01-cc-api-creds-secret.yaml`
```yaml
apiVersion: v1
kind: Secret
metadata:
  name: cc-api-creds                     # [LINK B] Matches cybercheck envFrom
  namespace: order-system                # [LINK A] Must be in same namespace
type: Opaque
stringData:
  CC_API_KEY: "demo-gateway-key-9876"    # Loaded as env var into cybercheck
```

### File 3: `02-ecommerce-deploy.yaml`
```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: ecommerce
  namespace: order-system                # [LINK A]
spec:
  replicas: 2
  selector:
    matchLabels:
      app: ecommerce
  template:
    metadata:
      labels:
        app: ecommerce                   # [LINK D] Matched by ecommerce Service
    spec:
      containers:
        - name: ecommerce-api
          image: nginx:1.27-alpine       # [LINK C] Valid, pinned image tag
          ports:
            - containerPort: 8080        # [LINK D] Canonical ecommerce port
          resources:
            requests:
              cpu: "50m"
              memory: "64Mi"             # Guaranteed RAM for scheduler
            limits:
              cpu: "200m"
              memory: "256Mi"            # Safe ceiling; prevents OOMKilled (137)
```

### File 4: `03-cybercheck-deploy.yaml`
```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: cybercheck
  namespace: order-system                # [LINK A]
spec:
  replicas: 1
  selector:
    matchLabels:
      app: cybercheck
  template:
    metadata:
      labels:
        app: cybercheck                  # [LINK D] Matched by cybercheck Service
    spec:
      containers:
        - name: cybercheck-api
          image: nginx:1.27-alpine       # [LINK C] Valid image tag
          ports:
            - containerPort: 8081        # [LINK D] Canonical cybercheck port
          envFrom:
            - secretRef:
                name: cc-api-creds       # [LINK B] Fixes CreateContainerConfigError
          resources:
            requests:
              cpu: "50m"
              memory: "64Mi"
            limits:
              cpu: "200m"
              memory: "128Mi"
```

### The 4 File-Connection Chains Map

Trace these four links to confirm why every workload in `order-system` starts cleanly without `Pending`, `CreateContainerConfigError`, `ImagePullBackOff`, or `OOMKilled`:

```text
[00-namespace.yaml]                      [02-ecommerce-deploy.yaml]
  name: order-system      <==[LINK A]==>   metadata.namespace: order-system
                                           resources.limits.memory: 256Mi (no OOM)
                                           image: nginx:1.27-alpine [LINK C]
                                             |
[01-cc-api-creds-secret.yaml]                | [LINK A]
  namespace: order-system <==[LINK A]========+
  name: cc-api-creds      <==[LINK B]==> [03-cybercheck-deploy.yaml]
                                           envFrom[0].secretRef.name: cc-api-creds
                                           labels.app: cybercheck [LINK D]
                                           containerPort: 8081    [LINK D]
```

---

## Section E: "Review the AI's Code" Audit Challenge

An AI assistant generated `labs/day-22/ai-audit-broken/order-workloads-ai.yaml` to deploy `ecommerce`, `shipping`, and `cybercheck` into `order-system`. **Hunt for 3 production workload bugs before reading the Answer Key.**

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: ecommerce
  namespace: order-system
spec:
  replicas: 1
  selector:
    matchLabels:
      app: ecommerce
  template:
    metadata:
      labels:
        app: ecommerce
    spec:
      containers:
        - name: ecommerce-api
          image: python:3.12-alpine
          command:
            - python3
            - -c
            - "x = bytearray(64 * 1024 * 1024); import time; time.sleep(3600)"
          ports:
            - containerPort: 8080
          resources:
            requests:
              memory: "16Mi"
            limits:
              memory: "32Mi"
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: shipping
  namespace: order-system
spec:
  replicas: 1
  selector:
    matchLabels:
      app: shipping
  template:
    metadata:
      labels:
        app: shipping
    spec:
      containers:
        - name: shipping-api
          image: nginx:1.99.9-doesnotexist
          ports:
            - containerPort: 8082
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: cybercheck
  namespace: order-system
spec:
  replicas: 1
  selector:
    matchLabels:
      app: cybercheck
  template:
    metadata:
      labels:
        app: cybercheck
    spec:
      containers:
        - name: cybercheck-api
          image: nginx:1.27-alpine
          ports:
            - containerPort: 8081
          envFrom:
            - secretRef:
                name: cc-api-creds-typo
```

### Audit Answer Key (3 Production Bugs Caught)

1. **Bug 1 — `ecommerce` Immediately Hits `OOMKilled` (Exit Code 137):**
   - **Where:** `ecommerce` allocates a 64 MiB `bytearray`, while `resources.limits.memory` is set to `"32Mi"`.
   - **Why it breaks production:** The Linux kernel OOM-kills the container within 1 second (<mark class="attn-highlight">Exit Code 137 = OOMKilled</mark>), putting `ecommerce` into `CrashLoopBackOff` and taking down the storefront.
   - **How to fix it:** Increase `resources.limits.memory` to `"256Mi"` (and `requests.memory` to `"128Mi"`) so the process has sufficient headroom.

2. **Bug 2 — `shipping` Stalls in `ErrImagePull` / `ImagePullBackOff`:**
   - **Where:** `shipping` uses `image: nginx:1.99.9-doesnotexist`.
   - **Why it breaks production:** That image tag does not exist in the registry. `kubelet` fails with `Failed to pull image ... manifest unknown` and enters `ImagePullBackOff`.
   - **How to fix it:** Change the image to a valid, pinned tag such as `nginx:1.27-alpine`.

3. **Bug 3 — `cybercheck` Stalls in `CreateContainerConfigError`:**
   - **Where:** `cybercheck` references `secretRef.name: cc-api-creds-typo`.
   - **Why it breaks production:** The canonical Secret in `order-system` is named `cc-api-creds`, not `cc-api-creds-typo`. `kubelet` refuses to start the container (`secret "cc-api-creds-typo" not found`).
   - **How to fix it:** Fix `secretRef.name` to `cc-api-creds` and ensure `01-cc-api-creds-secret.yaml` is applied in `order-system`.

---

## Section F: CKA Exam Speed & Inspection Toolkit

On the CKA exam, you do not have time to read 200 lines of `kubectl describe` output. Use these surgical commands to jump straight to the error.

### Fast Workload Triage Commands

| Goal | Command |
|---|---|
| List all non-Running Pods across all namespaces | `kubectl get pods -A --field-selector=status.phase!=Running,status.phase!=Succeeded` |
| Sort events by timestamp in `order-system` | `kubectl get events -n order-system --sort-by='.lastTimestamp'` |
| Jump straight to `Last State` / `Reason` / `Exit Code` | `kubectl get pod <pod> -n order-system -o jsonpath='{.status.containerStatuses[0].lastState}'` |
| Read crashed container logs (before restart) | `kubectl logs <pod> -n order-system --previous` |
| Check logs for a specific sidecar or init container | `kubectl logs <pod> -n order-system -c <container-name> --previous` |
| Attach ephemeral debug container to a distroless Pod | `kubectl debug -it <pod> -n order-system --image=busybox:1.36 --target=<container>` |
| Check Node allocatable CPU/RAM for `Pending` Pods | `kubectl describe nodes \| grep -A 5 "Allocated resources"` |
| Patch a Deployment image in 1 command | `kubectl set image deploy/shipping shipping-api=nginx:1.27-alpine -n order-system` |

### Fast Recovery Shortcuts

```bash
alias k=kubectl

# 1. Watch Pods recover live after a fix
k get pods -n order-system -w

# 2. Check all failed events across the entire cluster
k get events -A --field-selector type=Warning --sort-by='.lastTimestamp'

# 3. Quickly raise memory limits on a Deployment without editing full YAML
k set resources deploy/ecommerce -n order-system \
  --limits=memory=256Mi --requests=memory=128Mi
```

---

## Section G: End-of-Day CKA Practice Exam Questions (2 Tasks)

Practice diagnosing and fixing real workload failures inside `order-system` under exam time pressure.

### Task 1: Fix `OOMKilled` (Exit Code 137) on `ecommerce` (Target: 6 Minutes)
- **Namespace:** `order-system`
- **Setup:** Apply `labs/day-22/ai-audit-broken/order-workloads-ai.yaml` (after ensuring `order-system` and `cc-api-creds` exist).
- **Requirements:**
  1. Identify why `ecommerce` is restarting and verify its `Exit Code` and `Reason` in `/tmp/ecommerce-oom.txt`.
  2. Update the `ecommerce` Deployment so `resources.requests.memory` is `128Mi` and `resources.limits.memory` is `256Mi`.
  3. Confirm `ecommerce` reaches `Running (1/1 Ready)` with zero new restarts.

### Task 2: Fix `ImagePullBackOff` on `shipping` & `CreateContainerConfigError` on `cybercheck` (Target: 7 Minutes)
- **Namespace:** `order-system`
- **Requirements:**
  1. Diagnose why `shipping` cannot pull its image, then update its container image to `nginx:1.27-alpine`.
  2. Diagnose why `cybercheck` is stuck in `CreateContainerConfigError`, then fix its `secretRef` to point to `cc-api-creds`.
  3. Verify all three Deployments (`ecommerce`, `shipping`, `cybercheck`) show `1/1` Ready in `order-system`.

---

### Solution & Verification

<div class="callout-solution">
<strong>Task 1 Solution & Verification:</strong>

```bash
# 1. Inspect the crashing Pod and record Reason + Exit Code
POD=$(kubectl get pods -n order-system -l app=ecommerce \
  -o jsonpath='{.items[0].metadata.name}')
kubectl describe pod "$POD" -n order-system | \
  grep -E "Reason:|Exit Code:" > /tmp/ecommerce-oom.txt
cat /tmp/ecommerce-oom.txt
# Expected: Reason: OOMKilled / Exit Code: 137

# 2. Fix memory requests and limits
kubectl set resources deploy/ecommerce -n order-system \
  --requests=memory=128Mi --limits=memory=256Mi

# 3. Verify rollout succeeds
kubectl rollout status deploy/ecommerce -n order-system --timeout=60s
kubectl get pods -n order-system -l app=ecommerce
```
</div>

<div class="callout-solution">
<strong>Task 2 Solution & Verification:</strong>

```bash
# 1. Fix shipping image
kubectl describe pods -n order-system -l app=shipping | grep -i "Failed to pull"
kubectl set image deploy/shipping shipping-api=nginx:1.27-alpine -n order-system

# 2. Fix cybercheck secretRef typo (cc-api-creds-typo -> cc-api-creds)
kubectl describe pods -n order-system -l app=cybercheck | grep -i "secret"
kubectl patch deploy cybercheck -n order-system --type='json' \
  -p='[{"op":"replace","path":"/spec/template/spec/containers/0/envFrom/0/secretRef/name",
  "value":"cc-api-creds"}]'

# 3. Verify all three workloads are 1/1 Ready
kubectl rollout status deploy/shipping -n order-system --timeout=60s
kubectl rollout status deploy/cybercheck -n order-system --timeout=60s
kubectl get deploy,pods -n order-system
```
</div>
