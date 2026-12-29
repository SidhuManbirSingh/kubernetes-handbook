# Day 6: ConfigMaps, Secrets & Preventing Credential Leaks

**CKA Exam Domain:** Workloads & Scheduling (15%) & Cluster Architecture, Installation & Configuration (25%)  
**Online Order System Focus:** Hardening `ecommerce-config`, `shipping-config`, and `cc-api-creds` so `cybercheck` ("Verify Credit Card") never leaks secrets in `order-system`.

---

## Section A: Before You Read — Plain-English Keywords

Before we wire configuration and secrets safely, let us define every new security and config term in plain English.

| Keyword | Plain-English Meaning |
|---|---|
| **ConfigMap** | A Kubernetes object that stores non-secret settings (URLs, feature flags, log levels) as plain text key-value pairs. |
| **Secret** | A Kubernetes object for sensitive values (passwords, API keys, TLS certificates). Stored separately from Pods so you can restrict access with RBAC. |
| **Base64 Encoding** | A simple text format (`data:` in a Secret YAML) that turns bytes into safe ASCII letters. <mark class="attn-highlight">Base64 is NOT encryption—anyone with Secret read access can decode it in one command</mark>. |
| **stringData** | A convenience field in a Secret YAML where you write normal plaintext; Kubernetes automatically base64-encodes it when saving to `etcd`. |
| **Immutable ConfigMap/Secret** | Setting `immutable: true` locks the object so nobody can edit it in place, protecting apps from sudden config drift and reducing API Server load. |
| **envFrom vs valueFrom** | `envFrom` loads *every* key from a ConfigMap or Secret as environment variables; `valueFrom` (`secretKeyRef` / `configMapKeyRef`) picks one specific key. |
| **Volume-Mounted Secret** | Mounting a Secret as a read-only file (e.g., `/etc/secrets/API_KEY`) instead of an environment variable, keeping it out of `env` dumps and crash logs. |
| **securityContext** | Pod-level or container-level rules that lock down Linux permissions (such as `runAsNonRoot: true`, `allowPrivilegeEscalation: false`, `readOnlyRootFilesystem: true`). |
| **automountServiceAccountToken** | A Pod field (defaults to **`true`** in Kubernetes) that you should explicitly set to `false` on hardened apps to stop Kubernetes from mounting an API token inside `/var/run/secrets` if the app does not call the K8s API. |

---

## Section B: The Big Picture & Everyday Analogy

Every app in our Online Order System needs settings that change between environments: `ecommerce` needs `DB_HOST=customer-db-headless` in production and `localhost` on your laptop, while `cybercheck` needs a secret `API_KEY` to charge credit cards.

Beginners—and AI code generators—often paste `API_KEY=sk_live_12345` straight into a Deployment YAML or print all environment variables at startup. If that YAML lands in Git or a crash log, attackers steal your credit card gateway key in minutes.

Picture **a hotel front desk handling guest info vs. safe-deposit keys**:

1. **A ConfigMap (`ecommerce-config`) is the Hotel Welcome Brochure.** It lists the breakfast hours (`LOG_LEVEL: info`) and the restaurant phone extension (`DB_HOST: customer-db-headless`). Anyone on staff can read it, and you can swap it without rebuilding the hotel (the container image).
2. **A Secret (`cc-api-creds`) is a Sealed Safe-Deposit Envelope.** Even though the envelope is written in Base64 (like writing a note in pig Latin—**encoded, not locked**), Kubernetes lets you lock the drawer with **RBAC** and **etcd encryption at rest** so only `cybercheck` can open it.
3. **Volume Mounting vs. Env Vars is Carrying Cash vs. Keeping It in the Safe.** If you put `API_KEY` in an environment variable, a crash report or debug endpoint might accidentally print `env` to the logs. Mounting it as a read-only file inside `/etc/creds/` keeps it out of `env` dumps.
4. **Hardening (`securityContext`) is Locking the Staff-Only Doors.** Running as a non-root user (`runAsNonRoot: true`), disabling privilege escalation, and setting `automountServiceAccountToken: false` ensures that even if an attacker tricks `cybercheck`, they cannot take over the Worker Node or query the Kubernetes API.

---

## Section C: Deep-Dive Textbook Walkthrough

Let us examine how Kubernetes injects ConfigMaps and Secrets into Pods, and the exact security mistakes you must catch in production and on the CKA exam.

### 1. Three Ways to Inject ConfigMaps and Secrets
Kubernetes gives you three patterns to pass `ecommerce-config` or `cc-api-creds` into a container:

1. **Single Key via `env[].valueFrom`:** Best when your app expects a specific variable name like `CARD_GATEWAY_KEY`, while the Secret key is named `API_KEY`.
2. **All Keys via `envFrom`:** Best for non-sensitive ConfigMaps like `ecommerce-config` (`DB_HOST`, `LOG_LEVEL`) where you want all keys loaded at once.
3. **Files via `volumes` + `volumeMounts`:** Best for TLS certificates, config files (`nginx.conf`), or high-value Secrets (`cc-api-creds`). Every key becomes a filename inside `mountPath` (for example, `/etc/creds/API_KEY`).

**Bonus production benefit of Volume Mounts:** When you update a ConfigMap or Secret that is mounted as a **volume**, `kubelet` automatically refreshes the file inside the running container within ~60 seconds! By contrast, <mark class="attn-highlight">environment variables and `subPath` mounts do NOT auto-update</mark> until the Pod is restarted.

**Single-File Mounts with `subPath` (and Its CKA Gotcha):** Normally, mounting a ConfigMap or Secret at `/etc/nginx/conf.d` hides every existing file inside that directory. Adding `subPath` mounts just **one key** as a single file while leaving sibling files untouched—however, **volumes mounted with `subPath` do NOT auto-update** when the ConfigMap or Secret changes:

```yaml
volumeMounts:
  - name: ecommerce-cfg-vol
    mountPath: /etc/app/settings.conf  # Mounts 1 file without wiping /etc/app
    subPath: settings.conf             # Key inside ConfigMap; no live reload!
```

### 2. Why Base64 Is NOT Security (Base64 vs. `etcd` `EncryptionConfiguration`)
If you run `kubectl get secret cc-api-creds -n order-system -o yaml`, Kubernetes shows:
```text
data:
  API_KEY: Y2NfbGl2ZV9kZW1vXzk5ODE=
```
Anyone with read access to Secrets—or raw access to `etcd` snapshots—can run `echo Y2NfbGl2ZV9kZW1vXzk5ODE= | base64 -d` and read `cc_live_demo_9981` in one second. Real Secret security requires **four layers**:
1. **Never commit plaintext Secrets to Git:** Use `stringData` only in local/ephemeral labs, or use External Secrets Operator / Sealed Secrets in real repos.
2. **Enable Encryption at Rest in `etcd` (`EncryptionConfiguration`):** Pass `--encryption-provider-config=/etc/kubernetes/enc/enc.yaml` to `kube-apiserver` (Static Pod manifest) so Secrets are encrypted with AES-CBC or KMS before hitting `etcd`. Notice the provider order matters—Kubernetes encrypts new writes with the **first** provider (`aescbc`) and keeps `identity: {}` last only to read older unencrypted Secrets:

```yaml
apiVersion: apiserver.config.k8s.io/v1
kind: EncryptionConfiguration
resources:
  - resources: ["secrets"]
    providers:
      - aescbc:
          keys:
            - name: key1
              secret: <base64-encoded-32-byte-random-key>
      - identity: {}          # Fallback read-only for legacy plain secrets
```

3. **Restrict Secret `get`/`list` with RBAC:** Only `cybercheck-sa` or specific admins should read `cc-api-creds`.
4. **Harden the Pod with `securityContext`:** Prevent attackers from escalating privileges inside the container.

### 3. Essential Pod & Container Hardening (`securityContext`)
In `order-system`, every production Deployment should follow the principle of least privilege:
- **`automountServiceAccountToken: false`:** Unless `cybercheck` actually calls the Kubernetes API, do not mount the `cybercheck-sa` JWT token at `/var/run/secrets/kubernetes.io/serviceaccount/token`.
- **`runAsNonRoot: true` & `runAsUser: 10001`:** Forces the container to run as an unprivileged user, never `root` (`UID 0`).
- **`allowPrivilegeEscalation: false`:** Blocks `sudo` or setuid binaries from gaining extra Linux capabilities.
- **`readOnlyRootFilesystem: true`:** Stops attackers from writing malicious scripts to `/usr/bin` or `/app` (pair with an `emptyDir` mounted at `/tmp` if the app needs scratch space).
- **`capabilities: { drop: ["ALL"] }`:** Strips unnecessary Linux kernel capabilities from the container.

<div class="callout-interview">
<strong>Hire-Ready Interview Signal:</strong> If an interviewer asks <em>"If you update a Secret, do running Pods see the new value?"</em>, answer: <em>"Only if the Secret is mounted as a regular directory volume (without <code>subPath</code>), which <code>kubelet</code> syncs periodically. Environment variables injected via <code>envFrom</code> or <code>secretKeyRef</code> are read once at container start and require a Pod restart or <code>kubectl rollout restart</code>."</em>
</div>

---

## Section D: Multi-File Code Walkthrough & Connection Map

Let us inspect the four working YAML files in `labs/day-06/working/`, combining our canonical ConfigMaps (`ecommerce-config`, `shipping-config`), our `cc-api-creds` Secret, and a hardened `cybercheck` Deployment.

### File 1: `00-ecommerce-config.yaml`
```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: ecommerce-config      # [CHAIN 2] Mounted by ecommerce Deployment
  namespace: order-system
  labels:
    app: ecommerce
    tier: frontend
immutable: true               # Prevents accidental live edits in prod
data:
  DB_HOST: customer-db-headless
  LOG_LEVEL: info
```

> **Note before Day 7 Task 2:** Because `ecommerce-config` has `immutable: true` here, you cannot `kubectl patch` it in-place later—delete and recreate `ecommerce-config` (or omit `immutable: true`) before running Day 7 Task 2.

### File 2: `01-shipping-config.yaml`
```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: shipping-config       # [CHAIN 2] Mounted by shipping Deployment
  namespace: order-system
  labels:
    app: shipping
data:
  CARRIER_MODE: express
  INVENTORY_HOST: inventory-db-headless
```

### File 3: `02-cc-api-creds-secret.yaml`
```yaml
apiVersion: v1
kind: Secret
metadata:
  name: cc-api-creds          # [CHAIN 2] Mounted as volume by cybercheck
  namespace: order-system
  labels:
    app: cybercheck
type: Opaque
stringData:
  API_KEY: cc_live_demo_9981  # Encoded automatically by kube-apiserver
```

### File 4: `03-cybercheck-deploy.yaml`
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
      app: cybercheck         # [CHAIN 4]
  template:
    metadata:
      labels:
        app: cybercheck       # [CHAIN 1 & 4]
    spec:
      serviceAccountName: cybercheck-sa      # [CHAIN 4]
      automountServiceAccountToken: false    # Least privilege: no K8s API
      securityContext:
        runAsNonRoot: true                   # Never run as UID 0 (root)
        runAsUser: 10001
        runAsGroup: 10001
        fsGroup: 10001
      containers:
        - name: cybercheck-api
          image: python:3.12-slim
          command: ["python3", "-m", "http.server", "8081"]
          ports:
            - name: http
              containerPort: 8081            # [CHAIN 1]
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true     # Immutable container rootfs
            capabilities:
              drop: ["ALL"]
          volumeMounts:
            - name: cc-secret-vol            # [CHAIN 2] Secret as file!
              mountPath: /etc/creds
              readOnly: true
            - name: tmp-scratch              # Writable /tmp for Python
              mountPath: /tmp
          resources:
            requests:
              cpu: "100m"
              memory: "128Mi"
            limits:
              cpu: "250m"
              memory: "256Mi"
      volumes:
        - name: cc-secret-vol                # [CHAIN 2] Matches 02-cc-api-creds
          secret:
            secretName: cc-api-creds
            defaultMode: 0440                # Owner & group read-only
        - name: tmp-scratch
          emptyDir: {}
```

### Config, Secret & Security Connection Map

```text
[02-cc-api-creds-secret.yaml]
  metadata.name: cc-api-creds (key: API_KEY)
        ^
        | (Chain 2: volumes[].secret.secretName)
[03-cybercheck-deploy.yaml: Pod cybercheck-*]
  |-- spec.automountServiceAccountToken: false  (no K8s API token mounted)
  |-- spec.securityContext: runAsNonRoot: true, runAsUser: 10001, runAsGroup: 10001
  |-- volumes: cc-secret-vol (secretName: cc-api-creds, defaultMode: 0440)
  |     |
  |     v (volumeMounts: /etc/creds, readOnly: true)
  |-- container cybercheck-api (:8081):
        |-- reads /etc/creds/API_KEY (NOT exposed in `env`!)
        '-- readOnlyRootFilesystem: true + capabilities.drop: [ALL]
```

---

## Section E: "Review the AI's Code" Audit Challenge

An AI assistant generated `labs/day-06/ai-audit-broken/cybercheck-secrets-ai-pr.yaml` to deploy `cybercheck` with `cc-api-creds`. **Spot 3 dangerous security and config bugs before reading the Answer Key.**

```yaml
apiVersion: v1
kind: Secret
metadata:
  name: cc-api-creds
  namespace: order-system
type: Opaque
data:
  API_KEY: cc_live_demo_9981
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
          image: python:3.12-slim
          command: ["python3", "-m", "http.server", "8081"]
          ports:
            - containerPort: 8081
          env:
            - name: API_KEY
              value: "cc_live_demo_9981"
          securityContext:
            runAsUser: 0
            privileged: true
```

### Audit Answer Key (3 Production Bugs Caught)

1. **Bug 1 — Invalid Plaintext Inside `Secret.data` (`cc_live_demo_9981`):**
   - **Where:** `Secret/cc-api-creds` puts unencoded plaintext `cc_live_demo_9981` under `data:` instead of `stringData:`.
   - **Why it breaks production:** `data:` requires valid Base64 characters. The underscores (`_`) are illegal Base64, so `kube-apiserver` **rejects** the Secret on `kubectl apply` with `illegal base64 data`.
   - **How to catch it fast:** Always use `stringData:` for plaintext in YAML, or encode with `base64` before placing under `data:`.

2. **Bug 2 — Hardcoded Secret Directly in Deployment `env`:**
   - **Where:** `Deployment` sets `env: [{ name: API_KEY, value: "cc_live_demo_9981" }]` instead of referencing `cc-api-creds` via `secretKeyRef` or a Secret volume.
   - **Why it breaks production:** Anyone with read access to Deployments or Pods sees the live credit card API key in plaintext, and the Secret object is completely bypassed.
   - **How to catch it fast:** Search PRs for `value:` inside `env:` blocks when the key name contains `KEY`, `PASS`, `TOKEN`, or `SECRET`.

3. **Bug 3 — Root Container + `privileged: true`:**
   - **Where:** `securityContext` sets `runAsUser: 0` (root) and `privileged: true`.
   - **Why it breaks production:** `privileged: true` gives the container nearly full root access to the underlying Worker Node's kernel and devices—a massive security breach if `cybercheck` is compromised.
   - **How to catch it fast:** Run `kubectl get pods -n order-system -o jsonpath='{.items[*].spec.containers[*].securityContext}'` and reject any `privileged: true` or `runAsUser: 0`.

---

## Section F: CKA Exam Speed & Inspection Toolkit

| Goal | Command |
|---|---|
| Create a ConfigMap from literal values | `kubectl create cm ecommerce-config -n order-system --from-literal=DB_HOST=customer-db-headless --from-literal=LOG_LEVEL=info` |
| Create a ConfigMap from an existing file | `kubectl create cm app-props -n order-system --from-file=app.properties` |
| Create an Opaque Secret imperatively | `kubectl create secret generic cc-api-creds -n order-system --from-literal=API_KEY=cc_live_demo_9981` |
| Create a TLS Secret from cert & key files | `kubectl create secret tls order-tls -n order-system --cert=tls.crt --key=tls.key` |
| Decode a Secret key in one command | `kubectl get secret cc-api-creds -n order-system -o jsonpath='{.data.API_KEY}' \| base64 -d` |
| Verify mounted Secret file inside a Pod | `kubectl exec -n order-system deploy/cybercheck -- cat /etc/creds/API_KEY` |
| Verify non-root user ID inside a Pod | `kubectl exec -n order-system deploy/cybercheck -- id` |

---

## Section G: End-of-Day CKA Practice Exam Questions (2 Tasks)

Complete both tasks inside `order-system` before checking the solutions.

### Task 1: Create and Volume-Mount a Secret Without `env` Exposure (Target: 8 Minutes)
- **Namespace:** `order-system`.
- **Requirements:**
  1. Imperatively create a Secret named `payment-token` with key `TOKEN=pay_secret_777`.
  2. Create a Pod named `token-reader` using image `busybox:1.36` running `sleep 3600`.
  3. Mount `payment-token` as a read-only volume at `/etc/pay` (do **not** expose it as an environment variable).
  4. Verify `cat /etc/pay/TOKEN` prints `pay_secret_777` and `env` does **not** contain `pay_secret_777`.

### Task 2: Harden a Pod with `securityContext` & `immutable` ConfigMap (Target: 7 Minutes)
- **Namespace:** `order-system`.
- **Requirements:**
  1. Create an **immutable** ConfigMap named `hardened-cfg` with `MODE=strict`.
  2. Create a Pod named `hardened-app` (`busybox:1.36`, `sleep 3600`) that injects `hardened-cfg` via `envFrom`, sets `automountServiceAccountToken: false`, runs as user `10001` (`runAsNonRoot: true`), and sets `allowPrivilegeEscalation: false` + `readOnlyRootFilesystem: true`.
  3. Verify `id` inside `hardened-app` reports `uid=10001` and `ls /var/run/secrets` does not exist.

---

### Solution & Verification

<div class="callout-solution">
<strong>Task 1 Solution & Verification:</strong>

```bash
# 1. Create Secret imperatively
kubectl create secret generic payment-token -n order-system \
  --from-literal=TOKEN=pay_secret_777

# 2-3. Create Pod mounting Secret as volume at /etc/pay
cat <<'EOF' | kubectl apply -f -
apiVersion: v1
kind: Pod
metadata:
  name: token-reader
  namespace: order-system
spec:
  containers:
    - name: reader
      image: busybox:1.36
      command: ["sleep", "3600"]
      volumeMounts:
        - name: tok-vol
          mountPath: /etc/pay
          readOnly: true
  volumes:
    - name: tok-vol
      secret:
        secretName: payment-token
EOF

# 4. Verify file exists and env is clean
kubectl wait --for=condition=Ready pod/token-reader -n order-system --timeout=60s
kubectl exec token-reader -n order-system -- cat /etc/pay/TOKEN
kubectl exec token-reader -n order-system -- env | grep -c pay_secret_777 || true
```
</div>

<div class="callout-solution">
<strong>Task 2 Solution & Verification:</strong>

```bash
# 1. Create immutable ConfigMap
cat <<'EOF' | kubectl apply -f -
apiVersion: v1
kind: ConfigMap
metadata:
  name: hardened-cfg
  namespace: order-system
immutable: true
data:
  MODE: strict
EOF

# 2. Create hardened Pod
cat <<'EOF' | kubectl apply -f -
apiVersion: v1
kind: Pod
metadata:
  name: hardened-app
  namespace: order-system
spec:
  automountServiceAccountToken: false
  securityContext:
    runAsNonRoot: true
    runAsUser: 10001
  containers:
    - name: app
      image: busybox:1.36
      command: ["sleep", "3600"]
      envFrom:
        - configMapRef:
            name: hardened-cfg
      securityContext:
        allowPrivilegeEscalation: false
        readOnlyRootFilesystem: true
EOF

# 3. Verify UID 10001 and no mounted SA token
kubectl wait --for=condition=Ready pod/hardened-app -n order-system --timeout=60s
kubectl exec hardened-app -n order-system -- id
kubectl exec hardened-app -n order-system -- ls /var/run/secrets 2>&1 || true
```
</div>
