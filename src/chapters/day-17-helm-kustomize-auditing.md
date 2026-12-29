# Day 17: Helm & Kustomize — Reading Templates vs. Auditing Final Rendered Output

**CKA Exam Domain:** Cluster Architecture, Installation & Configuration (25%) / Workloads & Scheduling  
**Online Order System Focus:** Packaging `ecommerce` with Helm and `shipping` with Kustomize inside `order-system`, and auditing the **final rendered YAML** before it hits the cluster.

---

## Section A: Before You Read — Plain-English Keywords

Before we render a single chart or overlay, let us define every Helm and Kustomize term in plain English.

| Keyword | Plain-English Meaning |
|---|---|
| **Helm** | The package manager for Kubernetes (like `apt` or `npm`). It bundles related YAML templates, defaults, and metadata into one installable package. |
| **Helm Chart** | A folder containing a `Chart.yaml` file, a `values.yaml` file, and a `templates/` directory of YAML templates. |
| **`Chart.yaml`** | The ID card of a Helm Chart. It stores the chart's name, version, and the app version it deploys. |
| **`values.yaml`** | The settings file for a Helm Chart. Instead of editing 10 YAML files, you change `replicas: 3` or `image.tag: "1.27"` in `values.yaml`. |
| **Go Template (`{{ ... }}`)** | Placeholder syntax used inside Helm `templates/` files (for example, `{{ .Values.replicaCount }}`) that gets replaced with real values at render time. |
| **Helm Release** | One live installation of a Helm Chart inside a namespace. You can install the same chart twice with different release names. |
| **Helm Repository (`helm repo`)** | A remote catalog of packaged Helm Charts (like `bitnami` or `ingress-nginx`). You register it with `helm repo add`, refresh it with `helm repo update`, and browse it with `helm search repo`. |
| **Helm History & Rollback** | Helm records every release revision (`helm history`). If an upgrade breaks production, `helm rollback <release> <revision>` restores the last known-good version in seconds. |
| **`helm template`** | A safe, offline command that fills in all `{{ ... }}` placeholders and prints the **final plain YAML** to your screen without touching the cluster. |
| **Kustomize** | A template-free Kubernetes tool built directly into `kubectl` (`kubectl apply -k`). It takes valid, plain YAML and applies patches on top of it. |
| **Base & Overlay** | In Kustomize, **Base** holds the shared default YAML (`deployment.yaml`, `service.yaml`), while **Overlay** (`dev/`, `prod/`) holds environment-specific tweaks. |
| **`kustomization.yaml`** | The recipe file that tells Kustomize which YAML files to read and what labels, namespaces, image tags, ConfigMaps, or patches to apply. |
| **`configMapGenerator`** | A Kustomize feature that builds a `ConfigMap` from literals or files and appends a short content hash to its name (for example, `shipping-config-m92dm82mb7`) so Pods automatically roll when settings change. |
| **Rendered Output** | The final, plain Kubernetes YAML produced after Helm or Kustomize finishes all substitutions and patches. **This is what `kube-apiserver` actually receives.** |
| **`kubectl apply -k`** | Built-in `kubectl` command that runs Kustomize on a folder and applies the rendered output directly to your cluster. |

---

## Section B: The Big Picture & Everyday Analogy

Up to Day 16, we wrote plain YAML files for one environment (`order-system`). In real companies, however, you deploy the same **Online Order System** to `dev`, `staging`, and `prod`. Copy-pasting 20 YAML files into three folders quickly turns into a nightmare: someone updates an image tag in `staging` and forgets `prod`.

Helm and Kustomize solve this problem in two different ways. Picture **two different ways to run a franchise bakery**:

1. **Helm is a Fill-in-the-Blanks Recipe Book.** The master recipe (`templates/deployment.yaml`) has blanks like `{{ .Values.replicas }}` and `{{ .Values.image.tag }}`. Every store gets an order sheet (`values.yaml`) that fills in the blanks. If a store wants 5 ovens instead of 2, they change one number on their order sheet.
2. **Kustomize is a Standard Blueprint + Sticky-Note Overrides.** You start with a complete, valid, working blueprint (`base/deployment.yaml`) that has **zero** `{{ }}` placeholders. For the `prod` store, you attach a sticky-note list (`kustomization.yaml`) saying: *"Take the base blueprint, set `namespace: order-system`, change `replicas` to `3`, and stamp `env: prod` on every resource."*
3. **Why Auditing Rendered Output Matters:** You would never bake a cake without reading the final mixed recipe. Likewise, **never** review only `values.yaml` or `kustomization.yaml` in a pull request! Always run `helm template` or `kubectl kustomize` to inspect the **final rendered YAML**—because that is where indentation bugs, missing namespaces, and wrong `ServiceAccount` names hide.

---

## Section C: Deep-Dive Textbook Walkthrough

Let us compare how Helm and Kustomize render YAML, and learn the exact inspection workflow that catches bugs before deployment.

### 1. How Helm Works: Repositories, Charts & Release Lifecycle
A minimal Helm chart for our `ecommerce` service has three parts:

- `Chart.yaml`: Declares `apiVersion: v2`, `name: ecommerce`, and `version: 0.1.0`.
- `values.yaml`: Stores defaults like `replicaCount: 2`, `serviceAccountName: ecommerce-sa`, and `image.tag: "1.27-alpine"`.
- `templates/deployment.yaml`: Uses Go templates such as `{{ .Release.Namespace }}` and `{{ .Values.replicaCount }}`.

On the CKA exam, you must be fluent with the **complete Helm CLI lifecycle**—from adding a remote chart repo to rolling back or uninstalling a release:

```bash
# 1. Add a chart repository, refresh its index, and search available charts
helm repo add bitnami https://charts.bitnami.com/bitnami
helm repo update
helm search repo bitnami/nginx

# 2. Render locally to audit YAML before touching the cluster
helm template ecommerce ./helm-ecommerce -n order-system

# 3. Install a new release (or upgrade --install idempotently)
helm install ecommerce ./helm-ecommerce -n order-system --create-namespace
helm upgrade --install ecommerce ./helm-ecommerce \
  -n order-system --set replicaCount=3

# 4. Inspect releases, view revision history, roll back, or uninstall
helm list -A
helm history ecommerce -n order-system
helm rollback ecommerce 1 -n order-system
helm uninstall ecommerce -n order-system
```

**Common Helm Gotcha — Indentation & `nindent`:** YAML depends strictly on spaces. Inside Helm templates, helpers like `{{- toYaml .Values.securityContext | nindent 8 }}` insert a newline plus 8 spaces. If someone writes `nindent 6` instead of `nindent 8`, `helm template` produces **invalid YAML** or attaches `securityContext` to the wrong parent key!

**Common Helm Gotcha — `--namespace` vs. Hardcoded Namespace:** If a template omits `namespace: {{ .Release.Namespace }}`, `helm install ecommerce ./chart -n order-system` still works—Helm injects the release namespace automatically. **However**, if you run <mark class="attn-highlight">`helm template ecommerce ./chart` without `-n order-system`</mark>, the rendered YAML has no `namespace:` field and defaults to `default` if piped to `kubectl apply -f -`! Always pass `--namespace order-system` to `helm template`.

### 2. How Kustomize Works: `kustomization.yaml`, `configMapGenerator` & Patches
Kustomize is built directly into `kubectl` (no extra binary needed on the CKA exam). A `kustomization.yaml` file can:

- List input files or base folders under `resources:`
- Force a target namespace on **every** resource with `namespace: order-system`
- Generate hash-suffixed ConfigMaps automatically with `configMapGenerator:` (whenever a literal or file changes, Kustomize generates a new ConfigMap name like `shipping-config-m92dm82mb7` and updates any Pod references automatically, triggering a clean rolling restart!)
- Swap container image tags safely without touching base YAML (`images:`)
- Apply targeted YAML overrides (`patches:`)
- Render offline with `kubectl kustomize <dir>` and apply directly with `kubectl apply -k <dir>`

**Common Kustomize Gotcha — `commonLabels` vs. `labels`:** Older Kustomize examples use `commonLabels:` (<mark class="attn-highlight">deprecated in Kustomize v5+</mark>). Be careful! `commonLabels` injects labels into **both** `Deployment.spec.selector.matchLabels` **and** `Pod.metadata.labels`. Because `Deployment.spec.selector` is **immutable** in Kubernetes, adding a new `commonLabel` to an already-running Deployment causes `kubectl apply -k` to fail! Modern Kustomize uses `labels:` with `includeSelectors: false` when you only want metadata labels.

### 3. The Golden Rule: Audit the Final Rendered Output
Whether your team uses Helm or Kustomize, the **CKA and production audit rule** is identical:

1. Render the final YAML locally (`helm template ...` or `kubectl kustomize ...`).
2. Check **four things** in the rendered output:
   - `metadata.namespace` is `order-system` (not `default` or missing)
   - `spec.serviceAccountName` matches your least-privilege SA (`ecommerce-sa` or `shipping-sa`)
   - `securityContext` (`runAsNonRoot: true`, `allowPrivilegeEscalation: false`) survived templating/patching
   - `Service.spec.selector` still matches `Pod.metadata.labels` after any `namePrefix` or label transform!

<div class="callout-interview">
<strong>Hire-Ready Interview Signal:</strong> If an interviewer asks <em>"When would you choose Kustomize over Helm, and how do you safely review changes to either?"</em>, answer: Use Helm when distributing reusable, parameterized charts or installing third-party apps (like Prometheus or Ingress controllers); use Kustomize for in-house microservices when you want plain, template-free YAML with environment overlays. In both cases, render the final manifests in CI using <code>helm template</code> or <code>kubectl kustomize</code> and diff/audit the rendered output before applying.
</div>

---

## Section D: Multi-File Code Walkthrough & Connection Map

Let us inspect the four key files in `labs/day-17/working/`—covering our Helm chart for `ecommerce` and our Kustomize overlay + rendered output for `shipping`.

### File 1: `helm-ecommerce/values.yaml`
```yaml
replicaCount: 2                        # [LINK A] Feeds {{ .Values.replicaCount }}
serviceAccountName: ecommerce-sa       # [LINK A] Feeds Pod serviceAccountName
image:
  repository: nginxinc/nginx-unprivileged
  tag: "1.27-alpine"                   # [LINK A] Feeds container image tag
service:
  port: 80
  targetPort: 8080
```

### File 2: `helm-ecommerce/templates/deployment.yaml`
```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: {{ .Release.Name }}            # [LINK A] From helm template <name>
  namespace: {{ .Release.Namespace }}  # [LINK A] From --namespace order-system
spec:
  replicas: {{ .Values.replicaCount }} # [LINK A] Reads values.yaml
  selector:
    matchLabels:
      app: {{ .Release.Name }}
  template:
    metadata:
      labels:
        app: {{ .Release.Name }}
    spec:
      serviceAccountName: {{ .Values.serviceAccountName }} # [LINK A]
      securityContext:
        runAsNonRoot: true
        runAsUser: 10001
        seccompProfile:
          type: RuntimeDefault
      containers:
        - name: ecommerce-api
          image: "{{ .Values.image.repository }}:{{ .Values.image.tag }}"
          ports:
            - containerPort: {{ .Values.service.targetPort }}
          securityContext:
            allowPrivilegeEscalation: false
            capabilities:
              drop: ["ALL"]
```

### File 3: `kustomize-shipping/overlays/prod/kustomization.yaml`
```yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
namespace: order-system                # [LINK C] Forces namespace on all items
resources:
  - ../../base                         # [LINK B] Pulls base/deployment.yaml
configMapGenerator:
  - name: shipping-config              # [LINK C] Generates hashed ConfigMap
    literals:
      - SHIPPING_REGION=us-east-1
      - LOG_LEVEL=info
images:
  - name: nginxinc/nginx-unprivileged
    newTag: "1.27-alpine"              # [LINK C] Pins exact prod image tag
patches:
  - path: replicas-patch.yaml          # [LINK C] Scales shipping to 3 replicas
```

### File 4: `rendered-shipping.yaml` (Output of `kubectl kustomize`)
```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: shipping-config-m92dm82mb7     # [LINK C] Generated with content hash
  namespace: order-system              # [LINK C] Injected by kustomization.yaml
data:
  LOG_LEVEL: info
  SHIPPING_REGION: us-east-1
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: shipping
  namespace: order-system                # [LINK C] Injected by kustomization.yaml
spec:
  replicas: 3                            # [LINK C] Applied from replicas-patch.yaml
  selector:
    matchLabels:
      app: shipping
  template:
    metadata:
      labels:
        app: shipping                    # [LINK D] Must match Service selector
    spec:
      serviceAccountName: shipping-sa    # [LINK D] Preserved from base YAML
      securityContext:
        runAsNonRoot: true
        runAsUser: 10001
        seccompProfile:
          type: RuntimeDefault
      containers:
        - name: shipping-api
          image: nginxinc/nginx-unprivileged:1.27-alpine # [LINK C] Tag pinned
          ports:
            - containerPort: 8082
          envFrom:
            - configMapRef:
                name: shipping-config-m92dm82mb7 # [LINK C] Auto-rollout on change
          securityContext:
            allowPrivilegeEscalation: false
            capabilities:
              drop: ["ALL"]
```

### The 4 File-Connection Chains Map

Trace how inputs flow into **final rendered YAML** for both tools:

```text
[Helm Flow: ecommerce]
  helm-ecommerce/values.yaml  +  Chart.yaml
        |
        +==[LINK A]==>  templates/deployment.yaml ({{ .Values.* }} + {{ .Release.* }})
                              |
                              v  (helm template ecommerce ... -n order-system)
                        rendered-ecommerce.yaml (Plain YAML ready for kube-apiserver)

[Kustomize Flow: shipping]
  kustomize-shipping/base/deployment.yaml
        |
        +==[LINK B]==>  overlays/prod/kustomization.yaml (resources: ../../base)
                              |
                              +==[LINK C]==>  namespace + images + replicas-patch.yaml
                                                    |
                                                    v  (kubectl kustomize overlays/prod)
                                              rendered-shipping.yaml [LINK D]
                                                (namespace: order-system, replicas: 3,
                                                 serviceAccountName: shipping-sa)
```

---

## Section E: "Review the AI's Code" Audit Challenge

An AI assistant generated a Helm `values.yaml` + Kustomize `kustomization.yaml` snippet in `labs/day-17/ai-audit-broken/ai-packaging-broken.yaml`. **Find 3 production bugs before reading the Answer Key.**

```yaml
# --- Part 1: AI's Kustomize kustomization.yaml ---
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
resources:
  - deployment.yaml
  - service.yaml
commonLabels:
  release: v2
  env: prod
images:
  - name: nginx
    newTag: latest
---
# --- Part 2: AI's Rendered Helm Output ---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: ecommerce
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
          image: nginxinc/nginx-unprivileged:1.27-alpine
```

### Audit Answer Key (3 Production Bugs Caught)

1. **Bug 1 — Deprecated `commonLabels` Breaks Existing Deployments on Update:**
   - **Where:** `commonLabels:` in `kustomization.yaml` (`release: v2`).
   - **Why it breaks production:** `commonLabels` is deprecated in Kustomize v5+ and injects `release: v2` into `Deployment.spec.selector.matchLabels`. Because `spec.selector` is **immutable**, changing `release: v1` to `release: v2` causes `kubectl apply -k` to fail with `field is immutable`.
   - **How to fix it:** Use `labels:` with `includeSelectors: false` instead of `commonLabels`.

2. **Bug 2 — Mutable `newTag: latest` in Production:**
   - **Where:** `images[0].newTag: latest` in `kustomization.yaml`.
   - **Why it breaks production:** Using `:latest` means two Nodes can pull different versions of the container image, and rollbacks become impossible.
   - **How to fix it:** Pin an exact immutable tag like `1.27-alpine` or a SHA digest.

3. **Bug 3 — Rendered Helm Output Missing `namespace: order-system` and `serviceAccountName`:**
   - **Where:** Part 2 (`Deployment/ecommerce` rendered YAML).
   - **Why it breaks production:** There is no `metadata.namespace: order-system` (so `kubectl apply` puts it in `default`), and `serviceAccountName: ecommerce-sa` is missing (so it runs as `default` SA).
   - **How to catch it fast:** Always render with `helm template ecommerce ./chart -n order-system` and grep the output for `namespace:` and `serviceAccountName:`.

---

## Section F: CKA Exam Speed & Inspection Toolkit

The CKA exam tests Helm (`helm install`, `helm upgrade`, `helm list`, `helm rollback`, `helm template`) and Kustomize (`kubectl apply -k`, `kubectl kustomize`).

### Fast Helm & Kustomize Inspection Commands

| Goal | Command |
|---|---|
| Add a Helm repository and update its chart index | `helm repo add <name> <url> && helm repo update` |
| Search charts in added Helm repositories | `helm search repo <keyword>` (add `--versions` for all tags) |
| Render Helm chart locally without installing | `helm template ecommerce ./helm-ecommerce -n order-system` |
| Install a new Helm release | `helm install ecommerce ./helm-ecommerce -n order-system --create-namespace` |
| Install or upgrade a Helm release safely | `helm upgrade --install ecommerce ./helm-ecommerce -n order-system --create-namespace` |
| List all Helm releases across all namespaces | `helm list -A` |
| View revision history of a Helm release | `helm history ecommerce -n order-system` |
| Check what values a live Helm release is using | `helm get values ecommerce -n order-system` |
| Inspect the exact live YAML Helm deployed | `helm get manifest ecommerce -n order-system` |
| Roll back a broken Helm upgrade | `helm rollback ecommerce 1 -n order-system` |
| Uninstall a Helm release completely | `helm uninstall ecommerce -n order-system` |
| Render Kustomize overlay to stdout for auditing | `kubectl kustomize overlays/prod` |
| Apply a Kustomize overlay directly | `kubectl apply -k overlays/prod` |
| Diff Kustomize output against live cluster | `kubectl diff -k overlays/prod` |

---

## Section G: End-of-Day CKA Practice Exam Questions (2 Tasks)

Complete both tasks in your practice environment before checking the solutions.

### Task 1: Helm Template Audit, Install, Upgrade & Rollback (Target: 7 Minutes)
- **Context:** Use the `helm-ecommerce` chart in `labs/day-17/working/helm-ecommerce/` (or any local chart).
- **Requirements:**
  1. Render the chart offline into `/tmp/ecommerce-rendered.yaml` for namespace `order-system` with release name `ecommerce` and `replicaCount=3` (via `--set`), without installing it yet.
  2. Verify `/tmp/ecommerce-rendered.yaml` contains `namespace: order-system` and `replicas: 3`.
  3. Install revision 1 with `helm install` (`replicaCount=2`), upgrade to revision 2 with `helm upgrade --install` (`replicaCount=3`), inspect `helm history ecommerce -n order-system`, then roll back to revision 1 with `helm rollback`.

### Task 2: Kustomize Overlay Rendering & Dry-Run Verification (Target: 7 Minutes)
- **Context:** Use `labs/day-17/working/kustomize-shipping/overlays/prod/`.
- **Requirements:**
  1. Run `kubectl kustomize` on the `prod` overlay and save the rendered YAML to `/tmp/shipping-prod.yaml`.
  2. Confirm `/tmp/shipping-prod.yaml` includes the generated `shipping-config-*` ConfigMap, `namespace: order-system`, `replicas: 3`, and `serviceAccountName: shipping-sa`.
  3. Apply the Kustomize overlay to your cluster using `kubectl apply -k` and verify the `shipping` Deployment is running `3` Pods.

---

### Solution & Verification

<div class="callout-solution">
<strong>Task 1 Solution & Verification:</strong>

```bash
# 1. Render offline with --set replicaCount=3
helm template ecommerce ./labs/day-17/working/helm-ecommerce \
  -n order-system --set replicaCount=3 > /tmp/ecommerce-rendered.yaml

# 2. Audit rendered output
grep -E "namespace:|replicas:|serviceAccountName:" /tmp/ecommerce-rendered.yaml
# Expected: namespace: order-system, replicas: 3, serviceAccountName: ecommerce-sa

# 3. Install rev 1, upgrade to rev 2, check history, and roll back
helm install ecommerce ./labs/day-17/working/helm-ecommerce \
  -n order-system --create-namespace
helm upgrade --install ecommerce ./labs/day-17/working/helm-ecommerce \
  -n order-system --set replicaCount=3
helm list -A
helm history ecommerce -n order-system
helm rollback ecommerce 1 -n order-system
```
</div>

<div class="callout-solution">
<strong>Task 2 Solution & Verification:</strong>

```bash
# 1. Render Kustomize overlay
kubectl kustomize \
  ./labs/day-17/working/kustomize-shipping/overlays/prod \
  > /tmp/shipping-prod.yaml

# 2. Audit rendered output
grep -E "kind:|name:|namespace:|replicas:|serviceAccountName:" \
  /tmp/shipping-prod.yaml
# Expected: ConfigMap shipping-config-*, Deployment shipping,
#           namespace: order-system, replicas: 3, shipping-sa

# 3. Apply and verify
kubectl apply -k ./labs/day-17/working/kustomize-shipping/overlays/prod
kubectl get deploy,cm -n order-system
```
</div>
