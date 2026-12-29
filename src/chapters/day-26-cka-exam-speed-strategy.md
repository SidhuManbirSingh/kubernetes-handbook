# Day 26: CKA Exam Speed & Strategy — Imperative CLI Tricks, `kubectl explain`, `jsonpath` & Fast Docs Lookup

**CKA Exam Domain:** Cross-Domain Exam Execution (All 5 CKA Domains)  
**Online Order System Focus:** Generating `ecommerce`, `shipping`, and `cybercheck` manifests in seconds using `--dry-run=client -o yaml`, querying `order-system` fields with `jsonpath` and `kubectl explain --recursive`, and avoiding exam-day time traps.

---

## Section A: Before You Read — Plain-English Keywords

Before we practice our exam speedrun, let us define every CKA productivity tool and exam-day technique in plain English.

| Keyword | Plain-English Meaning |
|---|---|
| **Imperative Command** | Telling `kubectl` what to do directly in one shell line (like `kubectl create deploy ...`) instead of writing a 40-line YAML file by hand. |
| **--dry-run=client -o yaml** | Tells `kubectl` *"Do not send this to the cluster—just print the clean YAML skeleton to my screen so I can save and tweak it."* |
| **kubectl explain** | Built-in offline API documentation inside `kubectl` (e.g., `kubectl explain pod.spec.containers.livenessProbe`)—faster than opening a browser! |
| **--recursive** | A flag for `kubectl explain` that prints every nested field name in a resource tree so you never guess indentation or spelling. |
| **JSONPath (-o jsonpath=...)** | A lightweight query syntax for extracting exact values (like Node internal IPs or Pod names) from Kubernetes objects without manual copy-paste. |
| **custom-columns (-o custom-columns=...)** | Formats `kubectl get` output into a custom table—for example, showing Pod name alongside its exact image or CPU limit. |
| **kubectl config use-context** | Switches between exam clusters! Every CKA question starts by telling you which cluster context to run on—forgetting this fails the task. |
| **--force --grace-period=0** | Deletes a stuck or terminating Pod immediately during an exam instead of waiting 30 seconds per edit. |
| **vim / nano Exam Setup** | Setting `tabstop=2 shiftwidth=2 expandtab` in `~/.vimrc` so YAML indentation never breaks when you paste or edit manifests. |
| **Flag & Skip Strategy** | Skipping a 4% question that is taking too long, flagging it, and banking easy 7%–8% questions first so you never run out of time. |

---

## Section B: The Big Picture & Everyday Analogy

The CKA is not a multiple-choice trivia test—it is a **2-hour hands-on Linux and Kubernetes race** with 15 to 17 real-world tasks. Almost nobody fails the CKA because they do not understand Pods; people fail because they **run out of time** typing YAML from scratch or hunting through documentation.

Picture **a timed Formula 1 pit stop (`order-system` deployment under pressure)**:

1. **Imperative `--dry-run=client -o yaml` is your pneumatic impact wrench.** Hand-typing a `Deployment` + `Service` + `Secret` YAML takes 4 minutes and invites indentation typos. Running `kubectl create deploy ... --dry-run=client -o yaml > deploy.yaml` builds 90% of the car in **2 seconds**.
2. **`kubectl explain --recursive` is the blueprint stamped inside your helmet.** You do not need to waste 90 seconds searching `kubernetes.io/docs` just to remember whether `readOnlyRootFilesystem` goes under `Pod.spec.securityContext` or `containers[].securityContext`. `kubectl explain pod.spec.containers.securityContext` answers in **0.2 seconds**.
3. **`jsonpath` and `custom-columns` are your digital pit-lane scanner.** When a question says *"Write the `InternalIP` of all Ready nodes to `/tmp/nodes.txt`"*, you do not manually highlight and copy 5 IP addresses. One `jsonpath` command extracts them cleanly with zero typos.
4. **Switching `kubectl config use-context` is checking which garage you are standing in.** The CKA exam gives you 4–6 separate clusters. If you fix `ecommerce` in Cluster A when the question asked for Cluster B, you score **0 points** even if your YAML is flawless.

In our **Online Order System**, mastering these speed habits turns a 12-minute multi-file task (`shipping` Deployment + `Service` + `ConfigMap` + `NetworkPolicy`) into a calm 3-minute win—leaving you 20+ spare minutes at the end to verify every answer.

---

## Section C: Deep-Dive Textbook Walkthrough

Let us walk through the exact 5-minute exam setup and the four core speed techniques that save 30–40 minutes on exam day.

### 1. The First 60 Seconds: Exam Environment Setup
Before touching Question 1, set up your shell and editor once:

```bash
alias k=kubectl
export do="--dry-run=client -o yaml"
export now="--force --grace-period=0"
```

And configure `~/.vimrc` (shorthand `set et ts=2 sw=2`) so YAML never breaks on tabs:

```vim
set et ts=2 sw=2
```

If you prefer `nano`, add `set tabsize 2` and `set tabstospaces` to `~/.nanorc` so pressing `Tab` always inserts two spaces instead of an illegal YAML tab character.

Always check the context banner at the top of **every** question and run the exact <mark class="attn-highlight">`kubectl config use-context <context-name>`</mark> command provided. Also note if the question tells you to SSH into a specific node (`ssh <node>`), and remember to `exit` back to the base student node before starting the next question!

### 2. Imperative Generators (`$do`) for Every Common Resource
Memorize these six one-liners using `$do` (`--dry-run=client -o yaml`):
- **Namespace:** `k create ns order-system $do > 00-ns.yaml`
- **Secret:** `k create secret generic cc-api-creds -n order-system --from-literal=CC_API_KEY=demo $do > 01-secret.yaml`
- **Deployment:** `k create deploy ecommerce -n order-system --image=nginx:1.27-alpine --replicas=2 --port=8080 $do > 02-deploy.yaml`
- **Service (ClusterIP / NodePort):** `k expose deploy ecommerce -n order-system --port=80 --target-port=8080 $do > 03-svc.yaml`
- **Job / CronJob:** `k create job db-check -n order-system --image=busybox:1.36 $do -- /bin/sh -c "echo ok" > 04-job.yaml` (<mark class="attn-highlight">always place `$do` before `--`</mark>)
- **Role / RoleBinding:** `k create role pod-reader -n order-system --verb=get,list,watch --resource=pods $do > 05-role.yaml`

Notice how `k expose deploy ecommerce` automatically reads `ecommerce`'s labels (`app: ecommerce`) and writes the matching `Service` selector for you—eliminating label-typo bugs!

### 3. `kubectl explain` + `grep` (Faster Than Browser Docs)
In the CKA exam, you are allowed to use `kubernetes.io/docs`, **but** browser search eats precious minutes. Use `kubectl explain` first:

```bash
kubectl explain deployment.spec.strategy
kubectl explain pod.spec.containers.securityContext --recursive | grep -i root
kubectl explain networkpolicy.spec.egress --recursive
```

Save `kubernetes.io/docs` only for complex multi-resource YAML templates you cannot generate imperatively (such as `PersistentVolume` / `PersistentVolumeClaim`, `Ingress`, `Gateway` / `HTTPRoute`, or `NetworkPolicy` examples).

### 4. `jsonpath` and `custom-columns` Without Memorizing Complex Syntax
Many CKA tasks ask you to extract specific fields and write them to a file. Keep these three patterns ready:
- **Single field from one object:**
  `k get pod ecommerce-xxx -n order-system -o jsonpath='{.status.podIP}{"\n"}'`
- **Loop across a list of items (`{range .items[*]}`):**
  `k get nodes -o jsonpath='{range .items[*]}{.metadata.name}{"\t"}{.status.addresses[?(@.type=="InternalIP")].address}{"\n"}{end}'`
- **Simpler alternative (`custom-columns`):** Whenever a task does *not* force `jsonpath`, `-o custom-columns` is much easier to type under pressure:
  `k get pods -n order-system -o custom-columns="POD:.metadata.name,IMAGE:.spec.containers[*].image,NODE:.spec.nodeName" --no-headers`
- **Sorting by any field (`--sort-by`):** Combine `--sort-by` with `jsonpath` or `custom-columns` to answer ranking questions in one shot (for example, `k get pv --sort-by=.spec.capacity.storage` or `k get pods -n order-system --sort-by=.metadata.creationTimestamp`).

<div class="callout-interview">
<strong>Hire-Ready Interview Signal:</strong> If an interviewer asks <em>"How do you quickly generate and audit Kubernetes manifests without copying stale YAML from old projects?"</em>, answer: Use <code>kubectl create ... --dry-run=client -o yaml</code> to generate clean, version-accurate YAML skeletons, verify unfamiliar API fields locally with <code>kubectl explain --recursive</code>, and validate against cluster admission controllers with <code>kubectl apply --dry-run=server</code> before rolling out.
</div>

---

## Section D: Multi-File Code Walkthrough & Connection Map

Let us inspect the **clean, imperatively generated** manifests in `labs/day-26/working/` for `shipping` in `order-system`—created in under 60 seconds using `$do` and minimal edits.

### File 1: `00-namespace.yaml`
Generated via: `kubectl create ns order-system --dry-run=client -o yaml`
```yaml
apiVersion: v1
kind: Namespace
metadata:
  name: order-system                     # [LINK A] Target namespace
```

### File 2: `01-shipping-cm.yaml`
Generated via: `kubectl create cm shipping-config -n order-system --from-literal=LOG_LEVEL=info --dry-run=client -o yaml`
```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: shipping-config                  # [LINK B] Referenced by shipping
  namespace: order-system                # [LINK A]
data:
  LOG_LEVEL: info                        # [LINK B] Injected as env var
  PORT: "8082"                           # [LINK C] Canonical shipping port
```

### File 3: `02-shipping-deploy.yaml`
Generated via: `kubectl create deploy shipping -n order-system --image=nginx:1.27-alpine --replicas=2 --port=8082 --dry-run=client -o yaml` (then `envFrom` and `resources` added)
```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: shipping
  namespace: order-system                # [LINK A]
  labels:
    app: shipping
spec:
  replicas: 2
  selector:
    matchLabels:
      app: shipping
  template:
    metadata:
      labels:
        app: shipping                    # [LINK D] Matched by Service
    spec:
      containers:
        - name: shipping-api
          image: nginx:1.27-alpine
          ports:
            - containerPort: 8082        # [LINK C] Matches PORT & targetPort
          envFrom:
            - configMapRef:
                name: shipping-config    # [LINK B] Matches 01-shipping-cm.yaml
          resources:
            requests:
              cpu: "50m"
              memory: "64Mi"
            limits:
              cpu: "200m"
              memory: "128Mi"
```

### File 4: `03-shipping-svc.yaml`
Generated via: `kubectl expose deploy shipping -n order-system --port=80 --target-port=8082 --dry-run=client -o yaml`
```yaml
apiVersion: v1
kind: Service
metadata:
  name: shipping
  namespace: order-system                # [LINK A]
  labels:
    app: shipping
spec:
  type: ClusterIP
  selector:
    app: shipping                        # [LINK D] Auto-matched by expose!
  ports:
    - name: http
      port: 80
      targetPort: 8082                   # [LINK C] Matches containerPort 8082
```

### The 4 File-Connection Chains Map

Trace these four links to see how imperative commands keep `Namespace`, `ConfigMap`, `Deployment`, and `Service` 100% aligned:

```text
[00-namespace.yaml]                      [02-shipping-deploy.yaml]
  name: order-system      <==[LINK A]==>   metadata.namespace: order-system
                                           envFrom -> shipping-config  [LINK B]
[01-shipping-cm.yaml]                      containerPort: 8082         [LINK C]
  name: shipping-config   <==[LINK B]======+  labels.app: shipping     [LINK D]
  PORT: "8082"            <==[LINK C]======+
                                             |
[03-shipping-svc.yaml]                       | [LINK C] & [LINK D]
  selector.app: shipping  <==[LINK D]========+
  targetPort: 8082        <==[LINK C]========+
```

---

## Section E: "Review the AI's Code" Audit Challenge

An AI assistant generated `labs/day-26/ai-audit-broken/cka-speed-ai.yaml` during a timed drill to deploy `ecommerce` and expose it, plus a `Pod` running a quick `jsonpath` / `Job` check. **Hunt for 3 subtle exam-failing bugs before reading the Answer Key.**

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: ecommerce
  namespace: default
spec:
  replicas: 2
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
          image: nginx:1.27-alpine
          ports:
            - containerPort: 8080
---
apiVersion: v1
kind: Service
metadata:
  name: ecommerce
  namespace: order-system
spec:
  type: ClusterIP
  selector:
    app: ecommerce
  ports:
    - port: 80
      targetPort: 8080
---
apiVersion: batch/v1
kind: Job
metadata:
  name: order-check
  namespace: order-system
spec:
  template:
    spec:
      containers:
        - name: checker
          image: busybox:1.36
          command: ["sh", "-c", "echo order-system-ok"]
      restartPolicy: Always
```

### Audit Answer Key (3 Production & Exam Bugs Caught)

1. **Bug 1 — `ecommerce` Deployment Created in `default` Instead of `order-system`:**
   - **Where:** `Deployment/ecommerce` has `metadata.namespace: default`, while `Service/ecommerce` is in `order-system`.
   - **Why it breaks production & fails the CKA:** Forgetting `-n order-system` on `kubectl create deploy` is the #1 CKA speed-run mistake! The `ecommerce` Service in `order-system` has empty `Endpoints` because Services cannot select Pods across namespaces, and the exam grader scores 0 points.
   - **How to fix it:** Set `metadata.namespace: order-system` on `Deployment/ecommerce`.

2. **Bug 2 — Invalid `restartPolicy: Always` on a `Job`:**
   - **Where:** `Job/order-check` sets `spec.template.spec.restartPolicy: Always`.
   - **Why it breaks production & fails the CKA:** `kube-apiserver` **rejects** the `Job` immediately (`Unsupported value: "Always": supported values: "OnFailure", "Never"`). Running `kubectl create job ... $do` prevents this because it sets `restartPolicy: Never` automatically.
   - **How to fix it:** Change `restartPolicy` to `Never` (or `OnFailure`).

3. **Bug 3 — Missing `resources` Requests/Limits on `ecommerce-api`:**
   - **Where:** `Deployment/ecommerce` omits `resources.requests` and `resources.limits`.
   - **Why it breaks production:** Under load, `ecommerce` has no guaranteed CPU/RAM (`BestEffort` QoS) and is first to be evicted if a Node hits memory pressure.
   - **How to fix it:** Add `resources.requests` and `resources.limits` (or patch with `kubectl set resources`).

---

## Section F: CKA Exam Speed & Inspection Toolkit

Keep this cheat sheet in muscle memory so you never waste time typing long commands or searching docs unnecessarily.

### Fast CKA Exam Productivity Commands

| Goal | Command |
|---|---|
| Set exam aliases & dry-run variable | `alias k=kubectl; export do="--dry-run=client -o yaml"` |
| Switch cluster context (DO THIS FIRST!) | `kubectl config use-context <context-name>` |
| Inspect nested field schema offline | `kubectl explain deploy.spec.template.spec.containers --recursive \| less` |
| Extract Pod names & IPs with `jsonpath` | `kubectl get pods -n order-system -o jsonpath='{range .items[*]}{.metadata.name}{" "}{.status.podIP}{"\n"}{end}'` |
| Extract Node names & InternalIPs | `kubectl get nodes -o jsonpath='{range .items[*]}{.metadata.name}{" "}{.status.addresses[?(@.type=="InternalIP")].address}{"\n"}{end}'` |
| Sort Pods by restart count | `kubectl get pods -n order-system --sort-by='.status.containerStatuses[0].restartCount'` |
| Force-delete a stuck Pod in 0 seconds | `kubectl delete pod <pod> -n order-system --force --grace-period=0` |
| Replace a broken resource cleanly | `kubectl replace --force -f manifest.yaml` |

### Fast Docs Lookup Strategy (`kubernetes.io/docs`)
When you *do* open `kubernetes.io/docs` inside the exam browser:
1. Search exact object names: `"NetworkPolicy"`, `"PersistentVolumeClaim"`, `"Ingress"`, `"Gateway API"`.
2. Scroll straight to the **minimal YAML example**, click **Copy**, paste into `vim` (with `:set paste` if needed), and edit only the `metadata.name`, `namespace`, and spec values.
3. Never read long prose pages during the exam—use `kubectl explain` for single fields and `kubernetes.io/docs` only for multi-line YAML shapes.

---

## Section G: End-of-Day CKA Practice Exam Questions (2 Tasks)

Time yourself strictly on both tasks—aim to finish **both** in under 10 minutes total.

### Task 1: Imperative Speed-Build in `order-system` (Target: 5 Minutes)
- **Namespace:** `order-system` (create if missing).
- **Requirements:**
  1. Using imperative commands (`--dry-run=client -o yaml`), create a `ConfigMap` named `shipping-config` in `order-system` with `LOG_LEVEL=info` and `PORT=8082`.
  2. Create a `Deployment` named `shipping` in `order-system` with `2` replicas, image `nginx:1.27-alpine`, container port `8082`, and `envFrom` referencing `shipping-config`.
  3. Expose `shipping` as a `ClusterIP` Service named `shipping` on port `80` targeting `8082`.

### Task 2: `jsonpath` Extraction & `Job` Repair (Target: 5 Minutes)
- **Namespace:** `order-system`
- **Requirements:**
  1. Fix the `Job/order-check` definition from `labs/day-26/ai-audit-broken/cka-speed-ai.yaml` (or create it imperatively) in `order-system` so it runs `echo order-system-ok` with `restartPolicy: Never` and completes (`1/1`).
  2. Using `kubectl get pods` with `-o jsonpath` (or `-o custom-columns`), write the **Pod name and Pod IP** of every `app=shipping` Pod in `order-system` (one per line) to `/tmp/shipping-endpoints.txt`.

---

### Solution & Verification

<div class="callout-solution">
<strong>Task 1 Solution & Verification:</strong>

```bash
alias k=kubectl
export do="--dry-run=client -o yaml"

k create ns order-system $do | k apply -f -
k create cm shipping-config -n order-system \
  --from-literal=LOG_LEVEL=info --from-literal=PORT=8082 $do | k apply -f -

k create deploy shipping -n order-system \
  --image=nginx:1.27-alpine --replicas=2 --port=8082 $do > /tmp/shipping-deploy.yaml
# Add envFrom referencing shipping-config (or use kubectl set env)
k apply -f /tmp/shipping-deploy.yaml
k set env deploy/shipping -n order-system --from=configmap/shipping-config

k expose deploy shipping -n order-system --port=80 --target-port=8082 $do | k apply -f -

# Verification
k rollout status deploy/shipping -n order-system --timeout=60s
k get deploy,svc,ep,cm -n order-system
```
</div>

<div class="callout-solution">
<strong>Task 2 Solution & Verification:</strong>

```bash
# 1. Create and verify the Job imperatively
kubectl create job order-check -n order-system --image=busybox:1.36 -- \
  /bin/sh -c "echo order-system-ok"
kubectl wait --for=condition=complete job/order-check -n order-system --timeout=60s
kubectl logs job/order-check -n order-system

# 2. Extract shipping Pod names and Pod IPs with jsonpath
kubectl get pods -n order-system -l app=shipping \
  -o jsonpath='{range .items[*]}{.metadata.name}{" "}{.status.podIP}{"\n"}{end}' \
  > /tmp/shipping-endpoints.txt
cat /tmp/shipping-endpoints.txt
```
</div>
