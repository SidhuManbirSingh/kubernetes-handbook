# Day 16: Container Hardening — securityContext, Non-Root & Pod Security Standards

**CKA Exam Domain:** Cluster Architecture, Installation & Configuration / Workloads & Scheduling  
**Online Order System Focus:** Hardening `ecommerce` and `shipping` inside `order-system` using `securityContext` and Pod Security Standards (`restricted` / `baseline`) admission control.

---

## Section A: Before You Read — Plain-English Keywords

Before we lock down our containers, let us define every Linux and Kubernetes security term in plain English.

| Keyword | Plain-English Meaning |
|---|---|
| **root (UID 0)** | The all-powerful Linux superuser inside a container. If an attacker breaks out of a `root` container, they may gain `root` on the Worker Node itself. |
| **securityContext** | A YAML block on a Pod or Container that sets Linux security rules—such as which user ID runs the process and what kernel powers are removed. |
| **runAsNonRoot: true** | A strict rule telling `kubelet`: *"Refuse to start this container if its image tries to run as user ID `0` (`root`)."* |
| **runAsUser / runAsGroup** | Exact numeric Linux user ID (`UID`) and group ID (`GID`), such as `10001`, so the app runs as a harmless non-root user. |
| **allowPrivilegeEscalation: false** | Blocks a container process from gaining extra powers after it starts (for example, via `sudo` or `setuid` binaries). |
| **readOnlyRootFilesystem: true** | Makes the container's main disk read-only so attackers cannot download malware or rewrite app code inside a running Pod. |
| **emptyDir** | A temporary scratch folder created for a Pod. Used alongside `readOnlyRootFilesystem: true` so the app can still write logs or temp files to `/tmp`. |
| **Linux Capabilities** | Small pieces of `root` power (like binding port `80` or changing network settings). Dropping `["ALL"]` strips every dangerous kernel power. |
| **seccompProfile (RuntimeDefault)** | A Linux kernel filter that blocks rare, dangerous system calls so a compromised app cannot abuse the host kernel. |
| **Admission Control** | The final gatekeeper step inside `kube-apiserver` before saving a Pod to `etcd`. It can inspect, modify, or reject insecure YAML. |
| **Pod Security Admission (PSA)** | Kubernetes' built-in admission controller that enforces Pod Security Standards using simple labels on a Namespace. |
| **Pod Security Standards (PSS)** | Three official security levels: **Privileged** (no limits), **Baseline** (blocks known dangerous tricks), and **Restricted** (strictest, non-root + drop ALL). |
| **enforce / audit / warn** | The three PSS actions on a Namespace: `enforce` rejects bad Pods, `audit` logs them, and `warn` prints a warning to `kubectl`. |

---

## Section B: The Big Picture & Everyday Analogy

By default, many Docker images—including standard `nginx`—start as **`root` (UID 0)** with a writable filesystem and dozens of Linux capabilities. If a hacker finds a bug in our `ecommerce` web server, running as `root` makes it far easier for them to install tools, tamper with files, or attack the Worker Node.

Hardening containers is about **defense in depth**: even if an app has a bug, the container gives the attacker nowhere to go. Picture **a high-security bank branch**:

1. **Pod Security Standards (PSS) are the building code enforced by the City Inspector (`Admission Control`).** Before `order-system` even lets a new Pod move in, the Namespace label `pod-security.kubernetes.io/enforce: restricted` checks the blueprint. If the blueprint asks to run as `root`, the inspector rejects it at the door.
2. **`runAsNonRoot: true` and `capabilities.drop: ["ALL"]` are the employee's badge level.** The teller (`ecommerce-api`) does not get the bank manager's master key (`root`). They only get a regular clerk badge (`UID 10001`).
3. **`readOnlyRootFilesystem: true` is gluing down the furniture.** The teller cannot remodel the counter or swap out the vault lock. If they need scratch paper, they only get one small notepad (`emptyDir` mounted at `/tmp` or `/var/cache/nginx`).
4. **`allowPrivilegeEscalation: false` means no promotions during a shift.** A clerk cannot suddenly promote themselves to manager while standing at the desk.

In our **Online Order System**, `order-system` handles customer orders and credit card checks. Locking it down with `restricted` Pod Security Standards ensures that **no developer and no AI assistant** can accidentally deploy an insecure `root` container into production.

---

## Section C: Deep-Dive Textbook Walkthrough

Let us walk through how Pod Security Standards and `securityContext` work together, and the exact pitfalls that trip up engineers in production and on the CKA exam.

### 1. The Three Pod Security Standards (PSS) Levels
Kubernetes defines three built-in security profiles in `PodSecurityAdmission`:

1. **`privileged`:** Completely open. Allows `root`, host networking, and host disk mounts. Only used for cluster infrastructure in `kube-system` (like CNI plugins or storage drivers).
2. **`baseline`:** Blocks known privilege-escalation tricks—such as `hostNetwork: true`, `hostPath` volumes, `privileged: true`, and dangerous capabilities like `SYS_ADMIN`. However, `baseline` still allows containers to run as `root` (`UID 0`).
3. **`restricted`:** The production gold standard. It enforces everything in `baseline` **plus** strict requirements across <mark class="attn-highlight">`containers`, `initContainers`, and `ephemeralContainers`</mark>:
   - `securityContext.runAsNonRoot: true` (Pod or container level; never `runAsUser: 0`)
   - `securityContext.allowPrivilegeEscalation: false` (every container)
   - `securityContext.capabilities.drop: ["ALL"]` (every container; only `NET_BIND_SERVICE` may be added under `capabilities.add`)
   - `securityContext.seccompProfile.type: RuntimeDefault` (or `Localhost`)
   - **Allowed `volumes` only:** `configMap`, `csi`, `downwardAPI`, `emptyDir`, `ephemeral`, `persistentVolumeClaim`, `projected`, and `secret` (no `hostPath`)

### 2. Namespace Labels: `enforce`, `audit`, and `warn`
You turn on Pod Security Admission simply by adding labels to a Namespace—no extra CRDs or third-party tools required:

```yaml
metadata:
  name: order-system
  labels:
    pod-security.kubernetes.io/enforce: restricted
    pod-security.kubernetes.io/enforce-version: latest
    pod-security.kubernetes.io/audit: restricted
    pod-security.kubernetes.io/warn: restricted
```

*(You can optionally pin `enforce-version` to a specific minor release like `v1.31`; omitting it defaults to `latest`. Also note that <mark class="attn-highlight">`enforce` blocks **Pods** at admission time</mark>—if you apply a non-compliant `Deployment`, `warn` prints a warning immediately while `enforce` blocks the `ReplicaSet` when it tries to create the Pods.)*

**Pro Tip for Existing Clusters:** If you are migrating a legacy namespace that already has running Pods, start with `enforce: baseline` and `warn: restricted` + `audit: restricted`. That way, `kubectl` prints helpful warnings for non-compliant Pods without breaking existing deployments, and once fixed, you flip `enforce` to `restricted`.

### 3. Pod-Level vs. Container-Level `securityContext`
A common source of confusion is that `securityContext` appears in **two places** inside a Pod spec:

- **Pod-level (`spec.securityContext`):** Applies defaults to **all containers** in the Pod and controls volume ownership:
  - `runAsNonRoot: true`
  - `runAsUser: 10001`
  - `runAsGroup: 10001`
  - `fsGroup: 10001` (ensures mounted volumes are writable by group `10001`)
  - `seccompProfile: { type: RuntimeDefault }`
- **Container-level (`spec.containers[*].securityContext`):** Controls per-container kernel restrictions (and overrides Pod-level user settings if specified):
  - `allowPrivilegeEscalation: false`
  - `readOnlyRootFilesystem: true`
  - `capabilities: { drop: ["ALL"] }`

### 4. Why `readOnlyRootFilesystem: true` Crashes Naive Apps (and How to Fix It)
If you set `readOnlyRootFilesystem: true` on a standard web server like `nginx`, the Pod immediately enters `CrashLoopBackOff`! Why? Because `nginx` tries to write temporary files to `/var/cache/nginx`, `/var/run`, and `/tmp`, and Linux rejects the write with `Read-only file system`.

Furthermore, a non-root user (`UID 10001`) cannot bind to privileged port `80` (ports below `1024` require `NET_BIND_SERVICE` or `root`). That is why hardened `nginx` containers (like `nginxinc/nginx-unprivileged:1.27-alpine`) listen on **port `8080`** and use **`emptyDir` volume mounts** for `/var/cache/nginx`, `/var/run`, and `/tmp`.

<div class="callout-interview">
<strong>Hire-Ready Interview Signal:</strong> If an interviewer asks <em>"You turned on <code>readOnlyRootFilesystem: true</code> and <code>runAsNonRoot: true</code>, and now your Pod is in <code>CrashLoopBackOff</code>—what do you check?"</em>, answer: Check <code>kubectl logs</code> for <code>Read-only file system</code> or <code>Permission denied</code> on port 80; mount <code>emptyDir</code> volumes for writable temp/cache paths, switch the app to an unprivileged port like <code>8080</code>, and set <code>fsGroup</code> so the non-root UID owns mounted volumes.
</div>

---

## Section D: Multi-File Code Walkthrough & Connection Map

Let us inspect the four hardened YAML files for `ecommerce` inside `labs/day-16/working/`.

### File 1: `00-namespace-pss.yaml`
```yaml
apiVersion: v1
kind: Namespace
metadata:
  name: order-system                     # [LINK A]
  labels:
    pod-security.kubernetes.io/enforce: restricted  # Blocks non-compliant Pods
    pod-security.kubernetes.io/audit: restricted    # Logs violations in API audit
    pod-security.kubernetes.io/warn: restricted     # Prints kubectl warnings
```

### File 2: `01-ecommerce-sa.yaml`
```yaml
apiVersion: v1
kind: ServiceAccount
metadata:
  name: ecommerce-sa                     # [LINK B] Dedicated SA for ecommerce
  namespace: order-system                # [LINK A]
automountServiceAccountToken: false      # App does not call K8s API; no token!
```

### File 3: `02-ecommerce-hardened-deploy.yaml`
```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: ecommerce
  namespace: order-system                # [LINK A] Must pass PSS restricted!
spec:
  replicas: 2
  selector:
    matchLabels:
      app: ecommerce
  template:
    metadata:
      labels:
        app: ecommerce                   # [LINK D] Matched by Service selector
    spec:
      serviceAccountName: ecommerce-sa   # [LINK B] Matches 01-ecommerce-sa.yaml
      securityContext:                   # Pod-level hardening
        runAsNonRoot: true
        runAsUser: 10001
        runAsGroup: 10001
        fsGroup: 10001
        seccompProfile:
          type: RuntimeDefault
      containers:
        - name: ecommerce-api
          image: nginxinc/nginx-unprivileged:1.27-alpine
          ports:
            - containerPort: 8080        # [LINK D] Non-root port (>1024)
          securityContext:               # Container-level hardening
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities:
              drop: ["ALL"]
          volumeMounts:
            - name: tmp-dir              # [LINK C] Writable scratch space
              mountPath: /tmp
            - name: nginx-cache          # [LINK C] Writable nginx cache
              mountPath: /var/cache/nginx
            - name: nginx-run            # [LINK C] Writable PID file dir
              mountPath: /var/run
          resources:
            requests:
              cpu: "100m"
              memory: "128Mi"
            limits:
              cpu: "250m"
              memory: "256Mi"
      volumes:
        - name: tmp-dir                  # [LINK C] Backed by Pod emptyDir
          emptyDir: {}
        - name: nginx-cache              # [LINK C]
          emptyDir: {}
        - name: nginx-run                # [LINK C]
          emptyDir: {}
```

### File 4: `03-ecommerce-svc.yaml`
```yaml
apiVersion: v1
kind: Service
metadata:
  name: ecommerce-svc
  namespace: order-system                # [LINK A]
spec:
  type: ClusterIP
  selector:
    app: ecommerce                       # [LINK D] Matches Pod template label
  ports:
    - name: http
      port: 80
      targetPort: 8080                   # [LINK D] Matches unprivileged port
```

### The 4 File-Connection Chains Map

Trace these four links to verify that security admission, identity, writable scratch mounts, and traffic all align:

```text
[00-namespace-pss.yaml]                    [02-ecommerce-hardened-deploy.yaml]
  name: order-system        <==[LINK A]==>   metadata.namespace: order-system
  enforce: restricted       ===(gates)====>  Pod + Container securityContext
                                               |
[01-ecommerce-sa.yaml]                         | [LINK B]
  name: ecommerce-sa        <==[LINK B]========+  spec.serviceAccountName
                                               |
  [Inside 02-ecommerce-hardened-deploy.yaml]   | [LINK C]
    containers[0].volumeMounts[*].name <==[LINK C]==> spec.volumes[*].name
                                               |
[03-ecommerce-svc.yaml]                        | [LINK D]
  selector.app: ecommerce   <==[LINK D]========+  template.metadata.labels.app
  ports[0].targetPort: 8080 <==[LINK D]========+  containers[0].ports[0].containerPort
```

---

## Section E: "Review the AI's Code" Audit Challenge

An AI assistant generated `labs/day-16/ai-audit-broken/shipping-hardened-ai.yaml` to deploy `shipping` into our `restricted` `order-system` namespace. **Hunt for 3 production and admission-control bugs before reading the Answer Key.**

```yaml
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
        - name: shipping-api
          image: nginx:1.27-alpine
          ports:
            - containerPort: 80
          securityContext:
            runAsNonRoot: true
            readOnlyRootFilesystem: true
            allowPrivilegeEscalation: true
            capabilities:
              drop: ["NET_RAW"]
```

### Audit Answer Key (3 Production Bugs Caught)

1. **Bug 1 — Fails `restricted` Pod Security Standard (`allowPrivilegeEscalation` + `capabilities` + missing `seccompProfile`):**
   - **Where:** `securityContext.allowPrivilegeEscalation: true`, `capabilities.drop: ["NET_RAW"]`, and no `seccompProfile`.
   - **Why it breaks production:** Because `order-system` has `pod-security.kubernetes.io/enforce: restricted`, the ReplicaSet Controller's attempts to create Pods are **rejected by Admission Control**. Zero `shipping` Pods ever start!
   - **How to fix it:** Set `allowPrivilegeEscalation: false`, `capabilities.drop: ["ALL"]`, and `seccompProfile.type: RuntimeDefault`.

2. **Bug 2 — `runAsNonRoot: true` Without `runAsUser` on a `root` Image (`CreateContainerConfigError`):**
   - **Where:** `image: nginx:1.27-alpine` with `runAsNonRoot: true` and no `runAsUser`.
   - **Why it breaks production:** Standard `nginx:1.27-alpine` defaults to `USER root` (`UID 0`). `kubelet` sees `runAsNonRoot: true` and immediately blocks the container with `CreateContainerConfigError: container has runAsNonRoot and image will run as root`.
   - **How to fix it:** Use an unprivileged image (`nginxinc/nginx-unprivileged:1.27-alpine` on `shipping` port `8082`) and explicitly set `runAsUser: 10001`.

3. **Bug 3 — `readOnlyRootFilesystem: true` With No `emptyDir` Volume Mounts:**
   - **Where:** `readOnlyRootFilesystem: true` with zero `volumeMounts`.
   - **Why it breaks production:** Nginx crashes immediately (`CrashLoopBackOff`) when trying to write `/var/cache/nginx` and `/var/run/nginx.pid`.
   - **How to fix it:** Mount `emptyDir` volumes at `/tmp`, `/var/cache/nginx`, and `/var/run`.

---

## Section F: CKA Exam Speed & Inspection Toolkit

When a Deployment creates a ReplicaSet, `kubectl apply` can succeed even when Pod Security Admission **blocks** the Pods! Always check the ReplicaSet events on the CKA exam.

### Fast Security & Admission Inspection Commands

| Goal | Command |
|---|---|
| Check PSS labels on a Namespace | `kubectl get ns order-system --show-labels` |
| Spot Pods blocked by Pod Security Admission | `kubectl describe rs -n order-system` (look for `FailedCreate` events) |
| Check Pod-level `securityContext` on a Pod | `kubectl get pod <pod> -n order-system -o jsonpath='{.spec.securityContext}'` |
| Check container `securityContext` | `kubectl get pod <pod> -n order-system -o jsonpath='{.spec.containers[0].securityContext}'` |
| Verify the actual UID running inside a Pod | `kubectl exec -n order-system <pod> -- id` |
| Test if root filesystem is read-only | `kubectl exec -n order-system <pod> -- touch /test-write` (should fail!) |
| Dry-run PSS compliance (rejects Pods; warns on Deployments) | `kubectl apply --dry-run=server -f deploy.yaml` |

### Fast Imperative & Label Shortcuts

```bash
alias k=kubectl
export do="--dry-run=client -o yaml"

# 1. Enforce restricted Pod Security Standard on a namespace in 1 command
k label ns order-system \
  pod-security.kubernetes.io/enforce=restricted --overwrite
k label ns order-system \
  pod-security.kubernetes.io/warn=restricted --overwrite

# 2. Generate a Deployment skeleton fast, then add securityContext
k create deploy shipping -n order-system \
  --image=nginxinc/nginx-unprivileged:1.27-alpine \
  --port=8080 $do > shipping.yaml

# 3. Preview Admission Control warnings/errors BEFORE applying
k apply --dry-run=server -f shipping.yaml
```

---

## Section G: End-of-Day CKA Practice Exam Questions (2 Tasks)

Solve both tasks in your practice cluster before checking the solutions.

### Task 1: Namespace Pod Security Standards Enforcement (Target: 6 Minutes)
- **Namespace:** `order-system` (create if missing).
- **Requirements:**
  1. Label `order-system` so Pod Security Admission **enforces** `restricted`, **audits** `restricted`, and **warns** `restricted`.
  2. Attempt to create a Pod named `bad-root-pod` in `order-system` using `nginx:1.27-alpine` with no `securityContext`. Confirm that Admission Control rejects it.
  3. Save the exact rejection error message to `/tmp/psa-error.txt`.

### Task 2: Hardened Non-Root Pod With Read-Only Filesystem (Target: 8 Minutes)
- **Namespace:** `order-system` (with `restricted` PSS active).
- **Requirements:**
  1. Create a Pod named `hardened-shipping` in `order-system` using image `nginxinc/nginx-unprivileged:1.27-alpine` on port `8082`.
  2. Configure Pod-level `securityContext`: `runAsNonRoot: true`, `runAsUser: 10001`, `runAsGroup: 10001`, `fsGroup: 10001`, and `seccompProfile.type: RuntimeDefault`.
  3. Configure container-level `securityContext`: `allowPrivilegeEscalation: false`, `readOnlyRootFilesystem: true`, and `capabilities.drop: ["ALL"]`.
  4. Mount `emptyDir` volumes at `/tmp`, `/var/cache/nginx`, and `/var/run` so the Pod reaches `Running` (`1/1 Ready`).

---

### Solution & Verification

<div class="callout-solution">
<strong>Task 1 Solution & Verification:</strong>

```bash
kubectl create ns order-system --dry-run=client -o yaml | kubectl apply -f -
kubectl label ns order-system \
  pod-security.kubernetes.io/enforce=restricted \
  pod-security.kubernetes.io/audit=restricted \
  pod-security.kubernetes.io/warn=restricted --overwrite

# Attempt insecure Pod and capture the Admission Control rejection
kubectl run bad-root-pod -n order-system \
  --image=nginx:1.27-alpine 2> /tmp/psa-error.txt || true
cat /tmp/psa-error.txt
# Expected: Error from server (Forbidden): pods "bad-root-pod" is forbidden:
# violates PodSecurity "restricted:latest"...
```
</div>

<div class="callout-solution">
<strong>Task 2 Solution & Verification:</strong>

```bash
cat <<'EOF' | kubectl apply -f -
apiVersion: v1
kind: Pod
metadata:
  name: hardened-shipping
  namespace: order-system
spec:
  securityContext:
    runAsNonRoot: true
    runAsUser: 10001
    runAsGroup: 10001
    fsGroup: 10001
    seccompProfile:
      type: RuntimeDefault
  containers:
    - name: shipping
      image: nginxinc/nginx-unprivileged:1.27-alpine
      ports:
        - containerPort: 8082
      securityContext:
        allowPrivilegeEscalation: false
        readOnlyRootFilesystem: true
        capabilities:
          drop: ["ALL"]
      volumeMounts:
        - name: tmp
          mountPath: /tmp
        - name: cache
          mountPath: /var/cache/nginx
        - name: run
          mountPath: /var/run
  volumes:
    - name: tmp
      emptyDir: {}
    - name: cache
      emptyDir: {}
    - name: run
      emptyDir: {}
EOF

# Verification
kubectl wait --for=condition=Ready pod/hardened-shipping -n order-system --timeout=60s
kubectl exec -n order-system hardened-shipping -- id
# Expected: uid=10001 gid=10001 groups=10001
kubectl exec -n order-system hardened-shipping -- touch /should-fail 2>&1 || true
# Expected: touch: /should-fail: Read-only file system
```
</div>
