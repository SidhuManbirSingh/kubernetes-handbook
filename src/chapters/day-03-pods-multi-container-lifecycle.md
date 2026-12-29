# Day 3: Pods, Multi-Container Patterns & Container Lifecycles

**CKA Exam Domain:** Workloads & Scheduling (15%) & Troubleshooting (30%)  
**Online Order System Focus:** Running `cybercheck` ("Verify Credit Card") with an Init Container, a Log-Shipper Sidecar, and graceful shutdown inside `order-system`.

---

## Section A: Before You Read — Plain-English Keywords

Before we build multi-container Pods and trace container lifecycles, let us define every new term in plain English.

| Keyword | Plain-English Meaning |
|---|---|
| **Pod** | The smallest deployable unit in Kubernetes. It wraps one or more tightly coupled containers that share the same IP address and storage volumes. |
| **Init Container** | A helper container that runs to completion *before* the main app container starts. If it fails, Kubernetes restarts it until it succeeds. |
| **Sidecar Container (Classic)** | A helper container defined in `spec.containers` that runs *alongside* the main app container (for example, shipping logs or proxying TLS traffic). |
| **Native Sidecar Container** | A modern (Kubernetes 1.29+) sidecar defined inside `spec.initContainers` with `restartPolicy: Always`. It starts *before* the main app, stays running, and terminates cleanly when Jobs finish. |
| **Shared Volume (`emptyDir`)** | A temporary folder created when a Pod starts and deleted when the Pod dies. Any container inside the same Pod can read and write to it. |
| **Pod Phase** | The high-level life stage of a Pod: `Pending`, `Running`, `Succeeded`, `Failed`, or `Unknown`. |
| **Container State** | The detailed status of one container inside a Pod: `Waiting` (e.g., `ImagePullBackOff`), `Running`, or `Terminated` (e.g., `Completed` or `Error`). |
| **CrashLoopBackOff** | A status meaning a container keeps starting, crashing, and getting restarted by `kubelet` with longer and longer pauses (10s, 20s, 40s, up to 5m). |
| **RestartPolicy** | Tells `kubelet` when to restart a container: `Always` (default for Deployments), `OnFailure` (common for Jobs), or `Never`. |
| **Lifecycle Hooks (`postStart` / `preStop`)** | Container hooks triggered by `kubelet`: `postStart` runs immediately after container creation, while `preStop` runs *right before* `SIGTERM` so active requests finish cleanly. |
| **TerminationGracePeriod** | How many seconds (default `30`) Kubernetes waits after asking a container to stop gracefully (`SIGTERM`) before forcefully killing it (`SIGKILL`). |
| **Exit Code** | The number a Linux process returns when it stops: `0` means clean success; `1` means app error; `137` means killed (`SIGKILL` or OOMKilled); `143` means graceful `SIGTERM`. |

---

## Section B: The Big Picture & Everyday Analogy

Most beginners think "1 Pod = 1 Container." That is true about 80% of the time, such as our `ecommerce` API.

However, our **CyberCheck** ("Verify Credit Card") service has two extra jobs it should not cram into its main Python or Go code:
1. **Before it accepts a single credit card check**, it must wait until its configuration and dependencies are ready.
2. **While it runs**, it writes sensitive audit logs to a local file that must be streamed to our central log store without slowing down card verification.

Picture **an armored bank truck on a delivery route**:

1. **The Init Container is the Pre-Trip Safety Inspection.** Before the truck can leave the garage, the mechanic checks the brakes, verifies the vault lock, and signs the clipboard. Only when the mechanic finishes and steps out (`exit 0`) does the driver turn the key.
2. **The Main Container is the Driver.** The driver stays in the cab for the whole shift (`8081`), verifying transactions and dropping receipts into a locked tray.
3. **The Sidecar Container is the Guard riding shotgun.** The guard sits next to the driver in the **same truck** (sharing the same IP address and the same `emptyDir` receipt tray). The guard never drives; their only job is to read receipts from the tray and radio them to headquarters.
4. **The `preStop` Hook is the End-of-Shift Handover.** When dispatch calls the truck back to base (`kubectl delete pod`), the driver does not slam the brakes mid-intersection. They finish the current stop, hand over the clipboard, and shut down cleanly before the 30-second timer (`terminationGracePeriodSeconds`) runs out.

Keeping each job in its own small container lets your team update the log-shipper image without touching the credit-card verification code—and keeps both sharing the exact same network and disk space.

---

## Section C: Deep-Dive Textbook Walkthrough

Let us trace how Kubernetes starts, runs, and stops a multi-container Pod like `cybercheck` inside `order-system`.

### 1. Pod Startup Order: Init Containers First, App + Sidecar Together
When `kubelet` schedules a `cybercheck` Pod onto a Worker Node, it follows a strict sequence:

1. **Pause Container & Network:** `kubelet` creates the Pod sandbox (via CRI) and asks CNI for one shared IP address (for example, `10.244.2.15`). Every container inside the Pod shares `localhost` and this IP.
2. **Init Containers (Sequential):** `kubelet` runs each entry in `spec.initContainers` one by one, in order. Init Container #1 must exit with code `0` before Init Container #2 starts. If an Init Container fails, `kubelet` restarts it according to `restartPolicy`—the main `cybercheck` container stays in `Init:0/1` and never starts.
3. **Main + Sidecar Containers (Parallel):** Once all Init Containers succeed, `kubelet` starts every container in `spec.containers` **at the same time** (in parallel). Neither waits for the other.

Because all containers in the Pod share `localhost`, <mark class="attn-highlight">two containers in the same Pod can never bind the same port</mark>. If `cybercheck` listens on `8081`, any sidecar in that Pod must use a different port (or no port at all).

### 2. Sharing Files Safely with `emptyDir`
Containers inside a Pod have isolated filesystems by default. To let `cybercheck` write audit logs that `audit-sidecar` can read, we declare a Pod-level volume:

- Under `spec.volumes`, we define `name: audit-logs` with `emptyDir: {}`.
- Under `cybercheck.volumeMounts`, we mount `audit-logs` at `/var/log/cybercheck`.
- Under `audit-sidecar.volumeMounts`, we mount the **same** `audit-logs` volume (for example, at `/var/log/cybercheck` with `readOnly: true`).

Notice how Chain 3 (Storage) works even for temporary storage: `volumes[].name` must match `volumeMounts[].name` character-for-character.

### 3. Native Sidecar Containers (`initContainers` + `restartPolicy: Always`, K8s 1.29+)
Historically, sidecars were placed inside `spec.containers` alongside the main app ("classic sidecars"). That caused two real-world headaches:
1. **No startup ordering:** The main app could start before its log shipper or TLS proxy was ready.
2. **Broken Jobs:** In a `Job`, a classic sidecar never exits, trapping the Job in `Running` forever even after the main batch container exits `0`.

Starting in **Kubernetes 1.29+** (beta enabled by default, and **GA in Kubernetes 1.33**), Kubernetes solves both problems with **Native Sidecar Containers**. You declare the sidecar inside **`spec.initContainers`** and add **`restartPolicy: Always`** directly on that container:

```yaml
spec:
  initContainers:
    - name: audit-sidecar
      image: busybox:1.36
      restartPolicy: Always          # Makes this initContainer a Native Sidecar!
      command: ["sh", "-c", "tail -F /logs/audit.log"]
      startupProbe:                  # Main container waits until this passes
        exec:
          command: ["sh", "-c", "test -d /logs"]
      volumeMounts:
        - name: audit-logs
          mountPath: /logs
  containers:
    - name: cybercheck-api
      image: python:3.12-slim
      command: ["python3", "-m", "http.server", "8081"]
      volumeMounts:
        - name: audit-logs
          mountPath: /var/log/cybercheck
```

How `kubelet` manages a Native Sidecar:
- **Starts first:** `kubelet` starts `audit-sidecar` and waits for it to be started (and pass its `startupProbe`, if defined) *before* starting `cybercheck-api`.
- **Stays alive & restarts independently:** Unlike normal Init Containers (which must exit `0`), a Native Sidecar keeps running alongside the main container and restarts automatically if it crashes.
- **Stops last (and cleanly ends Jobs):** During shutdown, `kubelet` terminates main containers *first* and stops Native Sidecars *afterward*. Inside a `Job`, once the main container exits `0`, `kubelet` automatically sends `SIGTERM` to the Native Sidecar so the Job reaches `Completed`.

### 4. Lifecycle Hooks (`postStart` & `preStop`) and Graceful Termination
Kubernetes lets you hook into both the start and stop of a container using `spec.containers[].lifecycle`:

- **`postStart` hook:** Runs immediately after `kubelet` creates the container. It runs **asynchronously** alongside the container's `ENTRYPOINT` (there is no guarantee `postStart` finishes before the app binary starts). If the `postStart` command or HTTP call fails, `kubelet` kills the container and restarts it according to `restartPolicy`.
- **`preStop` hook:** Runs **synchronously** right before `kubelet` sends `SIGTERM` when a Pod enters `Terminating` state.

Here is the exact shutdown timeline when a Deployment scales down or rolls out a new image:

1. At the exact same moment, Kubernetes removes the Pod's IP from `EndpointSlices` (so `cybercheck-svc` stops sending new requests) **and** runs any `lifecycle.preStop` hook inside the container.
2. Why does a 5-second `preStop: sleep 5` matter in production? <mark class="attn-highlight">EndpointSlice removal and `SIGTERM` happen in parallel—without a short `preStop` sleep, in-flight requests drop</mark> while `kube-proxy` updates `iptables` rules! Sleeping 5 seconds lets active credit card requests finish before the app closes its socket.
3. After `preStop` finishes, `kubelet` sends **`SIGTERM`** (exit code `143`). The entire shutdown budget (`preStop` + `SIGTERM` handling) shares **`terminationGracePeriodSeconds`** (default `30s`). If the container is still running when that timer expires, `kubelet` sends **`SIGKILL`** (exit code `137`).

### 5. Reading Pod Failures Fast: `CrashLoopBackOff` vs `Error`
When a container fails, `kubectl get pods` shows clues in the `STATUS` column:
- **`Init:0/1` or `Init:CrashLoopBackOff`:** An Init Container is stuck or failing. Always pass `-c <init-container-name>` to `kubectl logs`.
- **`CrashLoopBackOff`:** A main or sidecar container started and exited with a non-zero exit code. Check `kubectl logs <pod> -n order-system -c <container> --previous` to see the crash message from the *last* run.
- **`OOMKilled` (Exit Code 137):** The container exceeded its `resources.limits.memory`. Check `kubectl describe pod` under `Last State`.

<div class="callout-interview">
<strong>Hire-Ready Interview Signal:</strong> If an interviewer asks <em>"Why would a Pod drop requests during a rolling update even when readiness probes are configured?"</em>, explain: <em>"EndpointSlice removal and <code>SIGTERM</code> happen asynchronously in parallel. Without a short <code>preStop</code> hook (such as <code>sleep 5</code>), the container may close port 8081 before <code>kube-proxy</code> finishes removing the Pod IP from node <code>iptables</code> rules."</em>
</div>

---

## Section D: Multi-File Code Walkthrough & Connection Map

Let us inspect the four working YAML files for `cybercheck` ("Verify Credit Card") in `labs/day-03/working/`. Notice how Init Container, main container, sidecar, Secret, and Service all wire together.

### File 1: `00-cybercheck-sa.yaml`
```yaml
apiVersion: v1
kind: ServiceAccount
metadata:
  name: cybercheck-sa         # [CHAIN 4] Referenced by Deployment spec
  namespace: order-system
  labels:
    app: cybercheck
```

### File 2: `01-cybercheck-secret.yaml`
```yaml
apiVersion: v1
kind: Secret
metadata:
  name: cc-api-creds          # [CHAIN 2] Referenced by secretKeyRef
  namespace: order-system
  labels:
    app: cybercheck
type: Opaque
stringData:
  API_KEY: cc_live_demo_9981  # Plaintext here; K8s base64-encodes on save
```

### File 3: `02-cybercheck-deploy.yaml`
```yaml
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
      app: cybercheck         # [CHAIN 4] Matches template.metadata.labels
  template:
    metadata:
      labels:
        app: cybercheck       # [CHAIN 1 & 4] Matched by Service & Deploy
    spec:
      serviceAccountName: cybercheck-sa    # [CHAIN 4]
      terminationGracePeriodSeconds: 35    # Allow preStop + graceful stop
      initContainers:
        - name: preflight-check
          image: busybox:1.36
          command:
            - sh
            - -c
            - "echo 'Init OK' > /var/log/cybercheck/audit.log"
          volumeMounts:
            - name: audit-logs             # [CHAIN 3] Matches spec.volumes
              mountPath: /var/log/cybercheck
      containers:
        - name: cybercheck-api
          image: python:3.12-slim
          command: ["python3", "-m", "http.server", "8081"]
          ports:
            - name: http
              containerPort: 8081          # [CHAIN 1] Matches targetPort
          env:
            - name: API_KEY
              valueFrom:
                secretKeyRef:
                  name: cc-api-creds       # [CHAIN 2] Matches Secret name
                  key: API_KEY             # [CHAIN 2] Matches Secret key
          lifecycle:
            preStop:
              exec:
                command: ["sh", "-c", "sleep 5"]
          volumeMounts:
            - name: audit-logs             # [CHAIN 3] Shared with sidecar
              mountPath: /var/log/cybercheck
          resources:
            requests:
              cpu: "100m"
              memory: "128Mi"
            limits:
              cpu: "250m"
              memory: "256Mi"
        - name: audit-sidecar
          image: busybox:1.36
          command: ["sh", "-c", "tail -F /logs/audit.log"]
          volumeMounts:
            - name: audit-logs             # [CHAIN 3] Same volume, read-only
              mountPath: /logs
              readOnly: true
          resources:
            requests:
              cpu: "50m"
              memory: "64Mi"
            limits:
              cpu: "100m"
              memory: "128Mi"
      volumes:
        - name: audit-logs                 # [CHAIN 3] Pod-scoped emptyDir
          emptyDir: {}
```

### File 4: `03-cybercheck-svc.yaml`
```yaml
apiVersion: v1
kind: Service
metadata:
  name: cybercheck-svc
  namespace: order-system
  labels:
    app: cybercheck
spec:
  type: ClusterIP
  selector:
    app: cybercheck           # [CHAIN 1] Matches Pod template labels
  ports:
    - name: http
      port: 80                # Callers dial http://cybercheck-svc:80
      targetPort: 8081        # [CHAIN 1] Matches containerPort: 8081
```

### Multi-Container & 4-Chain Connection Map

```text
[00-cybercheck-sa.yaml]               [01-cybercheck-secret.yaml]
  name: cybercheck-sa                   name: cc-api-creds (key: API_KEY)
        ^                                     ^
        | (Chain 4)                           | (Chain 2: secretKeyRef)
        +---------------+     +---------------+
                        |     |
[02-cybercheck-deploy.yaml: Pod cybercheck-*]
  |-- initContainers: preflight-check (writes /var/log/cybercheck/audit.log)
  |     | mounts volume: audit-logs (emptyDir)
  |     v (exits 0 before main containers start)
  |-- containers[0]: cybercheck-api (:8081) + preStop (sleep 5)
  |     | mounts volume: audit-logs -> /var/log/cybercheck
  |-- containers[1]: audit-sidecar (tail -F /logs/audit.log)
        | mounts volume: audit-logs -> /logs (readOnly: true)
        ^
        | (Chain 1: selector app: cybercheck, targetPort: 8081)
[03-cybercheck-svc.yaml: cybercheck-svc :80 -> 8081]
```

---

## Section E: "Review the AI's Code" Audit Challenge

An AI assistant generated `labs/day-03/ai-audit-broken/cybercheck-ai-pr.yaml` to run `cybercheck` with an Init Container and a Sidecar. **Hunt for 3 subtle production bugs before reading the Answer Key.**

```yaml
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
      serviceAccountName: cybercheck-sa
      initContainers:
        - name: wait-for-config
          image: busybox:1.36
          command: ["sh", "-c", "while true; do sleep 5; done"]
      containers:
        - name: cybercheck-api
          image: python:3.12-slim
          command: ["python3", "-m", "http.server", "8081"]
          ports:
            - containerPort: 8081
          volumeMounts:
            - name: audit-logs
              mountPath: /var/log/cybercheck
        - name: audit-sidecar
          image: python:3.12-slim
          command: ["python3", "-m", "http.server", "8081"]
          volumeMounts:
            - name: audit-data
              mountPath: /logs
      volumes:
        - name: audit-logs
          emptyDir: {}
```

### Audit Answer Key (3 Production Bugs Caught)

1. **Bug 1 — Init Container Never Exits (`while true` infinite loop):**
   - **Where:** `initContainers[0].command` runs `while true; do sleep 5; done`.
   - **Why it breaks production:** Init Containers **must exit with code `0`** before `spec.containers` can start. With an infinite loop, the Pod stays stuck in `Init:0/1` forever and `cybercheck-api` never boots.
   - **How to catch it fast:** Run `kubectl get pods -n order-system` (you will see `STATUS: Init:0/1`), then inspect `initContainers[0]` in `kubectl describe pod <pod> -n order-system`.

2. **Bug 2 — Volume Name Mismatch (`audit-data` vs `audit-logs`):**
   - **Where:** `audit-sidecar.volumeMounts[0].name` references `audit-data`, but `spec.volumes[0].name` is `audit-logs`.
   - **Why it breaks production:** `kube-apiserver` rejects the Pod spec immediately at `kubectl apply` (before `kubelet` ever sees it) because `volumeMounts[].name` must match an existing entry in `spec.volumes`.
   - **How to catch it fast:** `kubectl apply` fails immediately with a validation error (`spec.template.spec.containers[1].volumeMounts[0].name: Not found: "audit-data"`).

3. **Bug 3 — Port Collision Inside the Same Pod (`8081` twice):**
   - **Where:** Both `cybercheck-api` and `audit-sidecar` run `http.server 8081` inside the same Pod.
   - **Why it breaks production:** Containers in one Pod share the same network namespace (`localhost`). Whichever container starts second crashes immediately with `OSError: [Errno 98] Address already in use`, entering `CrashLoopBackOff`.
   - **How to catch it fast:** Check `kubectl logs <pod> -n order-system -c audit-sidecar --previous` to see the port bind error.

---

## Section F: CKA Exam Speed & Inspection Toolkit

Multi-container Pods require you to pass `-c <container-name>` on almost every `kubectl logs` or `kubectl exec` command.

| Goal | Command |
|---|---|
| List all containers (and init containers) in a Pod | `kubectl get pod <pod> -n order-system -o jsonpath='{.spec.initContainers[*].name}{"\n"}{.spec.containers[*].name}{"\n"}'` |
| Read logs from a specific Init Container | `kubectl logs <pod> -n order-system -c preflight-check` |
| Read logs from a crashed container's previous run | `kubectl logs <pod> -n order-system -c cybercheck-api --previous` |
| Follow logs from a sidecar live | `kubectl logs -f <pod> -n order-system -c audit-sidecar` |
| Open a shell in a specific container | `kubectl exec -it <pod> -n order-system -c cybercheck-api -- sh` |
| Check container exit codes & termination reasons | `kubectl describe pod <pod> -n order-system \| grep -A 8 "Last State"` |
| Imperatively generate a basic Pod YAML | `kubectl run test-pod -n order-system --image=busybox:1.36 --dry-run=client -o yaml > pod.yaml` |

---

## Section G: End-of-Day CKA Practice Exam Questions (2 Tasks)

Solve both tasks inside `order-system` before checking the solutions.

### Task 1: Multi-Container Pod with Init Container & Shared `emptyDir` (Target: 8 Minutes)
- **Namespace:** `order-system`.
- **Requirements:**
  1. Create a standalone Pod named `receipt-builder` in `order-system`.
  2. Add an Init Container named `init-header` (`busybox:1.36`) that writes `"ORDER RECEIPT READY"` into `/work/status.txt` and exits `0`.
  3. Add a main container named `app` (`busybox:1.36`) that sleeps for `3600` seconds (`sleep 3600`), and a sidecar container named `reader` (`busybox:1.36`) that runs `tail -F /data/status.txt`.
  4. Share a single `emptyDir` volume named `work-vol` mounted at `/work` in `init-header` and `app`, and at `/data` (`readOnly: true`) in `reader`.
  5. Verify `reader` logs display `"ORDER RECEIPT READY"`.

### Task 2: Debug a `CrashLoopBackOff` Multi-Container Pod (Target: 7 Minutes)
- **Namespace:** `order-system`.
- **Setup:** Run:
  `kubectl run broken-cc -n order-system --image=busybox:1.36 -- sh -c "echo 'missing API_KEY'; exit 1"`
- **Requirements:**
  1. Inspect the Pod status, exit code, and previous logs to confirm why `broken-cc` entered `CrashLoopBackOff`.
  2. Save the container's exact **Exit Code** and **Last State Reason** to `/tmp/broken-cc-report.txt`.
  3. Replace `broken-cc` with a healthy Pod of the same name that runs `sleep 3600` and has `terminationGracePeriodSeconds: 5`.

---

### Solution & Verification

<div class="callout-solution">
<strong>Task 1 Solution & Verification:</strong>

```bash
cat <<'EOF' | kubectl apply -f -
apiVersion: v1
kind: Pod
metadata:
  name: receipt-builder
  namespace: order-system
spec:
  initContainers:
    - name: init-header
      image: busybox:1.36
      command: ["sh", "-c", "echo 'ORDER RECEIPT READY' > /work/status.txt"]
      volumeMounts:
        - name: work-vol
          mountPath: /work
  containers:
    - name: app
      image: busybox:1.36
      command: ["sleep", "3600"]
      volumeMounts:
        - name: work-vol
          mountPath: /work
    - name: reader
      image: busybox:1.36
      command: ["tail", "-F", "/data/status.txt"]
      volumeMounts:
        - name: work-vol
          mountPath: /data
          readOnly: true
  volumes:
    - name: work-vol
      emptyDir: {}
EOF

# Wait for 2/2 Running, then inspect sidecar logs
kubectl wait --for=condition=Ready pod/receipt-builder -n order-system --timeout=60s
kubectl logs receipt-builder -n order-system -c reader
```
</div>

<div class="callout-solution">
<strong>Task 2 Solution & Verification:</strong>

```bash
# 1. Inspect exit code and reason
kubectl describe pod broken-cc -n order-system | grep -A 6 "Last State"
kubectl logs broken-cc -n order-system --previous

# 2. Save Exit Code and Reason to /tmp/broken-cc-report.txt
FMT='Reason={.status.containerStatuses[0].lastState.terminated.reason}'
FMT="$FMT ExitCode={.status.containerStatuses[0].lastState.terminated.exitCode}"
kubectl get pod broken-cc -n order-system \
  -o jsonpath="${FMT}{\"\n\"}" > /tmp/broken-cc-report.txt
cat /tmp/broken-cc-report.txt

# 3. Replace with healthy Pod with terminationGracePeriodSeconds: 5
kubectl delete pod broken-cc -n order-system --force --grace-period=0
cat <<'EOF' | kubectl apply -f -
apiVersion: v1
kind: Pod
metadata:
  name: broken-cc
  namespace: order-system
spec:
  terminationGracePeriodSeconds: 5
  containers:
    - name: broken-cc
      image: busybox:1.36
      command: ["sleep", "3600"]
EOF
kubectl get pod broken-cc -n order-system
```
</div>
