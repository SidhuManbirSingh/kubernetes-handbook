# Day 1: Cluster Architecture — Control Plane, Worker Nodes & The Reconciliation Loop

**CKA Exam Domain:** Cluster Architecture, Installation & Configuration (25%)  
**Online Order System Focus:** How the cluster receives, schedules, and self-heals the `ecommerce` ("Process Order") service inside `order-system`.

---

## Section A: Before You Read — Plain-English Keywords

Before we trace a single packet or read a line of YAML, let us define every new technical term you will see in this chapter in plain English.

| Keyword | Plain-English Meaning |
|---|---|
| **Control Plane** | The group of brain components that make decisions, store cluster state, and keep everything healthy. It usually does not run your app containers. |
| **Worker Node** | A Linux server (virtual machine or physical box) that provides CPU, memory, and disk to actually run your app containers. |
| **kube-apiserver** | The front door of the Control Plane. Every `kubectl` command and every internal component talks to the cluster through this HTTPS REST API. |
| **etcd** | A fast, reliable key-value database that stores every single Kubernetes object and its desired state. Only `kube-apiserver` talks to it. |
| **kube-scheduler** | The matchmaker. It watches for newly created Pods that do not have a home yet and picks the best Worker Node for each one. |
| **kube-controller-manager** | A background program that runs dozens of small watchdogs ("controllers"). Each watchdog compares what you asked for against what is actually running. |
| **kubelet** | The agent running directly on every Worker Node. It takes orders from the Control Plane, starts containers, and reports back whether they are healthy. |
| **kube-proxy** | A small networking helper on every Worker Node that writes Linux firewall/routing rules (`iptables` or `IPVS`) so Services can reach Pods. |
| **CRI (Container Runtime Interface)** | The standard plug-in contract that lets `kubelet` talk to container engines like `containerd` or `CRI-O` to pull images and start containers. |
| **CNI (Container Network Interface)** | The networking plug-in (such as Calico or Cilium) that gives every Pod its own unique IP address and enforces firewall rules. |
| **CSI (Container Storage Interface)** | The storage plug-in that attaches real cloud or local disks to Worker Nodes so databases can save files permanently. |
| **Manifest** | A YAML (or JSON) file that describes the Kubernetes objects you want to create, such as a Deployment or Service. |
| **Desired vs. Actual State** | **Desired State** is what your YAML asks for (for example, "run 3 copies of `ecommerce`"). **Actual State** is what is truly running on the nodes right now. |
| **Reconciliation Loop** | The never-ending cycle (*Observe -> Compare -> Fix*) that Kubernetes uses to push Actual State until it matches Desired State. |
| **Static Pod** | A special Pod managed directly by `kubelet` from a YAML file in `/etc/kubernetes/manifests/` on the node, without needing the API Server first. |

---

## Section B: The Big Picture & Everyday Analogy

If you have used Docker on your laptop, you already know how to run a single container with `docker run`. That works great for one app on one machine.

In production, however, our **Online Order System** has seven moving parts: an entry gateway, the `ecommerce` API, `cybercheck` for credit card checks, `shipping`, and two databases (`customer-db` and `inventory-db`). If a single server crashes at 3:00 AM, customers cannot place orders.

Kubernetes solves this by turning a group of Linux servers into **one self-healing system**. To understand how, picture a **busy restaurant**:

1. **The Control Plane is the Head Chef and Order Board.** The Head Chef (`kube-apiserver`) receives new order tickets, pins them onto the master clipboard (`etcd`), assigns each dish to a free station (`kube-scheduler`), and keeps checking that every station has the right number of cooks (`kube-controller-manager`).
2. **Worker Nodes are the Kitchen Stations.** Each station has a station supervisor (`kubelet`) who reads the assigned tickets, tells the actual cook (`containerd` via CRI) to cook the dish, makes sure plates can move between stations (`CNI` + `kube-proxy`), and grabs ingredients from the pantry (`CSI`).
3. **The Reconciliation Loop is the Head Chef's eyes.** If a cook walks out (a container crashes) or a stove breaks (a Worker Node goes offline), the Head Chef notices that Actual State (2 cooks) no longer matches Desired State (3 cooks) and immediately assigns a replacement.

In our **Online Order System**, you never SSH into Worker Node 2 and manually type `docker run ecommerce`. Instead, you hand a YAML manifest to the Head Chef (`kube-apiserver`) saying: *"Keep 3 copies of `ecommerce` running inside the `order-system` namespace."* The cluster's architecture handles the rest.

---

## Section C: Deep-Dive Textbook Walkthrough

Let us trace what actually happens inside Kubernetes, step by step, the moment you run `kubectl apply -f 01-ecommerce-deploy.yaml` to launch our **E-Commerce Service** ("Process Order").

<div class="inline-svg-diagram">
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 680 310" font-family="Segoe UI, Inter, sans-serif">
  <defs>
    <marker id="d1-arr" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
      <polygon points="0 0, 7 3.5, 0 7" fill="#111827"/>
    </marker>
    <marker id="d1-arr-b" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
      <polygon points="0 0, 7 3.5, 0 7" fill="#1D4ED8"/>
    </marker>
  </defs>
  <rect width="680" height="310" fill="#FFFFFF" rx="6"/>
  <text x="16" y="24" font-size="11.5" font-weight="800" fill="#111827">What Happens Inside Kubernetes When You Apply ecommerce-deploy.yaml</text>

  <!-- Step 1 -->
  <rect x="16" y="40" width="128" height="62" rx="6" fill="#FFFFFF" stroke="#111827" stroke-width="1.5"/>
  <text x="80" y="60" text-anchor="middle" font-size="10" font-weight="800" fill="#111827">1. kubectl apply</text>
  <text x="80" y="76" text-anchor="middle" font-size="8.5" fill="#4B5563">Sends YAML as JSON</text>
  <text x="80" y="90" text-anchor="middle" font-size="8.5" font-weight="700" fill="#1D4ED8">over HTTPS (:6443)</text>

  <line x1="144" y1="71" x2="170" y2="71" stroke="#1D4ED8" stroke-width="2" marker-end="url(#d1-arr-b)"/>

  <!-- Step 2 -->
  <rect x="174" y="40" width="166" height="62" rx="6" fill="#FFFFFF" stroke="#111827" stroke-width="1.5"/>
  <text x="257" y="59" text-anchor="middle" font-size="10" font-weight="800" fill="#111827">2. kube-apiserver</text>
  <text x="257" y="74" text-anchor="middle" font-size="8.4" fill="#4B5563">AuthN &rarr; AuthZ (RBAC)</text>
  <text x="257" y="88" text-anchor="middle" font-size="8.4" fill="#4B5563">&rarr; Admission &rarr; Validate</text>

  <line x1="340" y1="71" x2="366" y2="71" stroke="#111827" stroke-width="2" marker-end="url(#d1-arr)"/>

  <!-- Step 3 -->
  <rect x="370" y="40" width="136" height="62" rx="6" fill="#FFFFFF" stroke="#B91C1C" stroke-width="1.5"/>
  <text x="438" y="59" text-anchor="middle" font-size="10" font-weight="800" fill="#B91C1C">3. etcd</text>
  <text x="438" y="74" text-anchor="middle" font-size="8.4" fill="#4B5563">Saves Desired State</text>
  <text x="438" y="88" text-anchor="middle" font-size="8.4" fill="#4B5563">(replicas: 3) safely</text>

  <line x1="506" y1="71" x2="532" y2="71" stroke="#111827" stroke-width="2" marker-end="url(#d1-arr)"/>

  <!-- Step 4 -->
  <rect x="536" y="40" width="128" height="62" rx="6" fill="#FFFFFF" stroke="#111827" stroke-width="1.5"/>
  <text x="600" y="58" text-anchor="middle" font-size="9.5" font-weight="800" fill="#111827">4. Controllers</text>
  <text x="600" y="73" text-anchor="middle" font-size="8.3" fill="#4B5563">Deploy &rarr; ReplicaSet</text>
  <text x="600" y="87" text-anchor="middle" font-size="8.3" fill="#4B5563">&rarr; 3 Pending Pods</text>

  <!-- Arrow down from Step 4 to Step 5 -->
  <line x1="600" y1="102" x2="600" y2="132" stroke="#111827" stroke-width="2" marker-end="url(#d1-arr)"/>

  <!-- Step 5 -->
  <rect x="466" y="136" width="198" height="62" rx="6" fill="#FFFFFF" stroke="#111827" stroke-width="1.5"/>
  <text x="565" y="155" text-anchor="middle" font-size="10" font-weight="800" fill="#111827">5. kube-scheduler</text>
  <text x="565" y="170" text-anchor="middle" font-size="8.4" fill="#4B5563">Filter + Score Worker Nodes</text>
  <text x="565" y="184" text-anchor="middle" font-size="8.4" fill="#4B5563">Sets spec.nodeName = worker-1</text>

  <line x1="466" y1="167" x2="438" y2="167" stroke="#111827" stroke-width="2" marker-end="url(#d1-arr)"/>

  <!-- Step 6 -->
  <rect x="242" y="136" width="192" height="62" rx="6" fill="#FFFFFF" stroke="#111827" stroke-width="1.5"/>
  <text x="338" y="155" text-anchor="middle" font-size="10" font-weight="800" fill="#111827">6. kubelet (on worker-1)</text>
  <text x="338" y="170" text-anchor="middle" font-size="8.4" fill="#4B5563">Sees Pod assigned to me!</text>
  <text x="338" y="184" text-anchor="middle" font-size="8.4" fill="#4B5563">Calls CRI, CNI, CSI plugins</text>

  <line x1="242" y1="167" x2="214" y2="167" stroke="#111827" stroke-width="2" marker-end="url(#d1-arr)"/>

  <!-- Step 7 -->
  <rect x="16" y="136" width="194" height="62" rx="6" fill="#FFFFFF" stroke="#1D4ED8" stroke-width="1.5"/>
  <text x="113" y="155" text-anchor="middle" font-size="10" font-weight="800" fill="#1D4ED8">7. Pod Running &amp; Ready</text>
  <text x="113" y="170" text-anchor="middle" font-size="8.4" fill="#4B5563">containerd starts app (:8080)</text>
  <text x="113" y="184" text-anchor="middle" font-size="8.4" fill="#4B5563">CNI gives IP; kubelet reports OK</text>

  <!-- Bottom note -->
  <rect x="16" y="216" width="648" height="78" rx="6" fill="#FFFFFF" stroke="#111827"/>
  <text x="28" y="236" font-size="9.5" font-weight="800" fill="#111827">Notice the Hub-and-Spoke Pattern:</text>
  <text x="28" y="253" font-size="8.8" fill="#4B5563">1. kube-scheduler NEVER talks to kubelet directly. It only updates spec.nodeName via kube-apiserver.</text>
  <text x="28" y="268" font-size="8.8" fill="#4B5563">2. kubelet NEVER writes to etcd directly. It reports status back to kube-apiserver, which updates etcd.</text>
  <text x="28" y="283" font-size="8.8" fill="#4B5563">3. Every component watches kube-apiserver for changes. This loose coupling is why Kubernetes scales.</text>
</svg>
</div>

### Step 1–3: The API Server Gatekeeper and `etcd`
When you run `kubectl apply`, your CLI converts your YAML into JSON and sends an HTTPS request to `kube-apiserver` on port `6443`. Think of `kube-apiserver` as a strict security gatekeeper with three checkpoints:

1. **Authentication (Who are you?):** Checks your client certificate or bearer token from `~/.kube/config`.
2. **Authorization (Are you allowed?):** Checks **RBAC** rules to verify you have permission to create Deployments in namespace `order-system`.
3. **Admission Control (Is this safe and valid?):** Runs mutating plugins (which might inject defaults) and validating plugins (which reject malformed YAML or insecure Pods).

Only after passing all three gates does `kube-apiserver` write your Deployment into **`etcd`**. Remember this rule for the CKA exam: <mark class="attn-highlight">`kube-apiserver` is the ONLY component in the entire cluster that talks directly to `etcd`</mark>.

### Step 4–5: Controllers and the Scheduler
Once `etcd` saves the Deployment, two Control Plane brains react almost immediately:

- **The Deployment Controller & ReplicaSet Controller** (inside `kube-controller-manager`) notice a new Deployment asking for `replicas: 3`. The Deployment Controller creates a **ReplicaSet**, and the ReplicaSet Controller creates **3 Pod records** in `etcd`. Right now, those Pods are in `Pending` state because `spec.nodeName` is empty.
- **`kube-scheduler`** watches `kube-apiserver` for Pods with an empty `spec.nodeName`. For each Pod, it runs a two-step algorithm:
  1. **Filtering:** Crosses out any Worker Node that lacks enough free CPU/memory, has blocking Taints, or fails `nodeSelector` rules.
  2. **Scoring:** Ranks the remaining nodes (for example, preferring nodes with more free RAM or spreading Pods across different nodes) and binds the Pod by setting `spec.nodeName: worker-1`.

### Step 6–7: `kubelet` + CRI, CNI, and CSI on the Worker Node
Every Worker Node runs **`kubelet`**, which watches `kube-apiserver` for Pods assigned to its own node name. When `worker-1`'s `kubelet` sees our `ecommerce` Pod, it coordinates three standard plug-ins:

- **CRI (`containerd`):** Pulls the container image (e.g., `nginx:1.27-alpine`) and starts the isolated Linux process using cgroups and namespaces. **Crucial CKA rule:** `containerd` and `kubelet` must use the **same Linux cgroup driver**. On modern `systemd`-based Linux nodes (`kubeadm`), you must set `SystemdCgroup = true` under `[plugins."io.containerd.grpc.v1.cri".containerd.runtimes.runc.options]` in `/etc/containerd/config.toml` (and restart `containerd`) so it matches `kubelet`'s `cgroupDriver: systemd`; otherwise `kubelet` becomes unstable or fails to start Pods. You can inspect this layer directly on a node with `crictl ps`.
- **CNI (e.g., Calico or Cilium):** Creates the Pod's virtual network interface and assigns a unique cluster IP (such as `10.244.1.5`).
- **CSI:** Attaches and mounts any requested storage volumes (used heavily by `customer-db` and `inventory-db` starting on Day 5 and Day 8).

Meanwhile, **`kube-proxy`** on every Worker Node watches Services and `EndpointSlices` (preferred over legacy `Endpoints` in Kubernetes 1.33+ for scalability), updating local `iptables` or `IPVS` rules so traffic hitting `ecommerce-svc` forwards to `10.244.1.5:80`.

### Static Pods: The Bootstrap Trick
You might wonder: *"If `kubelet` watches `kube-apiserver`, how does `kube-apiserver` itself start when a cluster boots?"*

In `kubeadm` clusters (covered on Day 19 and tested heavily on the CKA), `kubelet` on the Control Plane node watches a local folder: **`/etc/kubernetes/manifests/`**. Any YAML file placed there (`kube-apiserver.yaml`, `etcd.yaml`, `kube-scheduler.yaml`, `kube-controller-manager.yaml`) is started directly by `kubelet` as a **Static Pod**.

<div class="callout-interview">
<strong>Hire-Ready Interview Signal:</strong> If an interviewer asks <em>"How do you recover a cluster if <code>kube-apiserver</code> won't start and <code>kubectl</code> hangs?"</em>, answer: SSH into the Control Plane node, inspect <code>/etc/kubernetes/manifests/kube-apiserver.yaml</code>, and use <code>crictl ps -a</code> + <code>crictl logs &lt;id&gt;</code> because <code>kubelet</code> runs Control Plane components as Static Pods independently of the API Server.
</div>

---

## Section D: Multi-File Code Walkthrough & Connection Map

In real projects, AI tools and platform teams split resources into separate files. Let us examine the three starter files for our `ecommerce` service inside `labs/day-01/working/`.

> *Note:* Today we run `nginx:1.27-alpine` on `:80` for a quick Day 1 smoke test; starting in Day 2, `ecommerce` switches to `python:3.12-slim` on `:8080` (`ecommerce-svc` `80 -> 8080`).

### File 1: `00-namespace.yaml`
```yaml
apiVersion: v1
kind: Namespace
metadata:
  name: order-system          # Isolates all 7 Online Order System apps
  labels:
    project: online-orders    # Helpful for NetworkPolicies & org queries
```

### File 2: `01-ecommerce-deploy.yaml`
```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: ecommerce
  namespace: order-system     # Must match 00-namespace.yaml metadata.name
spec:
  replicas: 3                 # Desired State: keep 3 Pods running 24/7
  selector:
    matchLabels:
      app: ecommerce          # Deployment owns Pods with this label
  template:
    metadata:
      labels:
        app: ecommerce        # [LINK A] Must match Service spec.selector!
        tier: frontend
    spec:
      containers:
        - name: ecommerce-api
          image: nginx:1.27-alpine
          ports:
            - name: http
              containerPort: 80  # [LINK B] Port app listens on inside Pod
          resources:
            requests:            # Guaranteed minimum for kube-scheduler
              cpu: "100m"
              memory: "128Mi"
            limits:              # Hard ceiling to protect Worker Node
              cpu: "250m"
              memory: "256Mi"
```

### File 3: `02-ecommerce-svc.yaml`
```yaml
apiVersion: v1
kind: Service
metadata:
  name: ecommerce-svc
  namespace: order-system     # Must be in the SAME namespace as Pods
spec:
  type: ClusterIP             # Internal virtual IP inside the cluster
  selector:
    app: ecommerce            # [LINK A] Must match Pod template labels!
  ports:
    - name: http
      port: 80                # Port other services call (ecommerce-svc:80)
      targetPort: 80          # [LINK B] Must match containerPort in Pod!
```

### The Traffic Chain Connection Map

When you trace multi-file YAML, always verify that the **linking fields** match character-for-character across files:

```text
[File: 02-ecommerce-svc.yaml]                 [File: 01-ecommerce-deploy.yaml]
  metadata.namespace: order-system  <======>    metadata.namespace: order-system
  spec.selector:                                spec.template.metadata.labels:
    app: ecommerce                  ==[LINK A]==> app: ecommerce
  spec.ports[0].targetPort: 80      ==[LINK B]==> containers[0].ports[0].containerPort: 80
                                                         |
                                                         v
                                                [Auto-created EndpointSlice]
                                                  endpoints:
                                                    - 10.244.1.5:80
                                                    - 10.244.2.9:80
                                                    - 10.244.2.14:80
```

Notice why `spec.selector` in the Service points to **`spec.template.metadata.labels`** on the Deployment—not the Deployment's own `metadata.name`! Services route to **Pods**, never to Deployments directly.

---

## Section E: "Review the AI's Code" Audit Challenge

An AI coding assistant was asked to generate a single-file manifest (`labs/day-01/ai-audit-broken/ecommerce-ai-pr.yaml`) to deploy the `ecommerce` service into `order-system`. **Before looking at the Answer Key below, read every line and hunt for 3 subtle bugs that will break production.**

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: ecommerce
  namespace: order-system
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
            - containerPort: 80
---
apiVersion: v1
kind: Service
metadata:
  name: ecommerce-svc
  namespace: order-system
spec:
  type: ClusterIP
  selector:
    app: ecommerce-web
  ports:
    - port: 80
      targetPort: 8080
```

### Audit Answer Key (3 Production Bugs Caught)

1. **Bug 1 — Traffic Chain Broken (`selector` vs `labels` mismatch):**
   - **Where:** `Service.spec.selector` says `app: ecommerce-web`, while the Deployment's `template.metadata.labels` says `app: ecommerce`.
   - **Why it breaks production:** <mark class="attn-highlight">Both the Deployment and Service apply without any error, yet the `EndpointSlice` stays empty</mark>. Every order request to `ecommerce-svc` fails with `Connection refused` or `503`.
   - **How to catch it fast:** Run `kubectl get endpointslices -n order-system` (or `kubectl describe svc ecommerce-svc -n order-system` and check the `Endpoints:` line). If it says `<none>`, your labels do not match.

2. **Bug 2 — Traffic Chain Broken (`targetPort` vs `containerPort` mismatch):**
   - **Where:** The `nginx:1.27-alpine` container listens on `containerPort: 80`, but the Service sends traffic to `targetPort: 8080`.
   - **Why it breaks production:** Even after fixing Bug 1, `kube-proxy` forwards packets to port `8080` on the Pod, where `nginx` is not listening, causing `Connection refused`.
   - **How to catch it fast:** Compare `TargetPort` in `kubectl describe svc ecommerce-svc -n order-system` against `Port` in `kubectl describe pod <pod> -n order-system`.

3. **Bug 3 — Missing Resource Requests/Limits & No Non-Root Hardening:**
   - **Where:** The container block has no `resources.requests` or `resources.limits`, and no `securityContext`.
   - **Why it breaks production:** Without `requests`/`limits`, the Pod gets **BestEffort** quality-of-service, meaning `kubelet` will kill it **first** if a Worker Node runs low on memory, and a memory leak in `ecommerce` can crash `customer-db` on the same node.
   - **How to catch it fast:** Run `kubectl get pod <pod> -n order-system -o jsonpath='{.status.qosClass}'`. If it prints `BestEffort`, resource specs are missing.

---

## Section F: CKA Exam Speed & Inspection Toolkit

On the CKA exam, you do not have time to guess. Memorize these fast inspection commands and imperative shortcuts.

### Read-Only Cluster & Architecture Inspection Commands

| Goal | Command |
|---|---|
| Check node health, K8s version, OS & runtime | `kubectl get nodes -o wide` |
| List all Control Plane & system Pods | `kubectl get pods -n kube-system -o wide` |
| Inspect a node's CPU/RAM capacity & taints | `kubectl describe node <node-name>` |
| Verify API resources & shortnames (`po`, `deploy`, `svc`) | `kubectl api-resources` |
| Check why a Pod is stuck or failing | `kubectl describe pod <pod> -n order-system` |
| Check if a Service actually found its Pods | `kubectl get endpointslices -n order-system` |
| Sort cluster events by newest first | `kubectl get events -n order-system --sort-by=.lastTimestamp` |
| Read `kubelet` logs on a broken node (via SSH) | `journalctl -u kubelet -n 50 --no-pager` |
| List containers on a node when `apiserver` is down | `crictl ps -a` |

### Fast Imperative CLI Shortcuts (The 30% Speed Boost)

```bash
# Set these two helpers at the start of every practice session or exam
alias k=kubectl
export do="--dry-run=client -o yaml"

# 1. Create a namespace in 1 second
k create ns order-system

# 2. Generate a Deployment YAML without typing boilerplate
k create deploy ecommerce --image=nginx:1.27-alpine \
  --replicas=3 --port=80 -n order-system $do > 01-deploy.yaml

# 3. Generate a matching ClusterIP Service YAML
k expose deploy ecommerce --name=ecommerce-svc \
  --port=80 --target-port=80 -n order-system $do > 02-svc.yaml
```

---

## Section G: End-of-Day CKA Practice Exam Questions (2 Tasks)

Try solving both tasks on a local cluster (`kind`, `minikube`, `k3s`, or killer.sh) **before** reading the solutions.

### Task 1: Control Plane & Worker Node Architecture Audit (Target: 6 Minutes)
- **Context:** General cluster inspection (no changes to cluster state).
- **Requirements:**
  1. List all nodes in your cluster and write the **name** and **Container Runtime** version of every node to `/tmp/node-runtime.txt` (one node per line).
  2. Identify the Control Plane Pod responsible for storing cluster state (`etcd` or equivalent in your lab) in `kube-system` and save its Pod name to `/tmp/state-pod.txt`.
  3. Find out which directory on a Control Plane node `kubeadm` uses to launch Control Plane components as Static Pods (hint: check `kubelet` config or inspect the `kube-apiserver` Pod annotations/ownerReferences).

### Task 2: Rapid Imperative Deployment, Service Wiring & Self-Healing Test (Target: 8 Minutes)
- **Namespace:** `order-system` (create it if it does not exist).
- **Requirements:**
  1. Using imperative `kubectl` commands, create a Deployment named `ecommerce` in `order-system` using image `nginx:1.27-alpine`, with `3` replicas and container port `80`.
  2. Expose `ecommerce` with a ClusterIP Service named `ecommerce-svc` on port `80` targeting `80`.
  3. Verify that the `EndpointSlice` for `ecommerce-svc` lists **3** ready IP addresses.
  4. Delete one `ecommerce` Pod and verify that the Reconciliation Loop immediately creates a replacement Pod so 3 are running again.

---

### Solution & Verification

<div class="callout-solution">
<strong>Task 1 Solution & Verification:</strong>

```bash
# 1. Record node names and container runtime versions
kubectl get nodes --no-headers \
  -o custom-columns=NAME:.metadata.name,RUNTIME:.status.nodeInfo.containerRuntimeVersion \
  > /tmp/node-runtime.txt
cat /tmp/node-runtime.txt

# 2. Find the etcd Pod in kube-system
kubectl get pods -n kube-system -l component=etcd \
  -o jsonpath='{.items[0].metadata.name}' > /tmp/state-pod.txt
cat /tmp/state-pod.txt

# 3. Verify Static Pod owner (ownerReferences kind: Node)
kubectl describe pod -n kube-system "$(cat /tmp/state-pod.txt)" \
  | grep -E "Controlled By|kubernetes.io/config.source"
# In kubeadm clusters, static Pod manifests live in /etc/kubernetes/manifests/
```
</div>

<div class="callout-solution">
<strong>Task 2 Solution & Verification:</strong>

```bash
# 1. Create namespace and Deployment imperatively
kubectl create ns order-system
kubectl create deploy ecommerce -n order-system \
  --image=nginx:1.27-alpine --replicas=3 --port=80

# 2. Expose Deployment as ecommerce-svc
kubectl expose deploy ecommerce -n order-system \
  --name=ecommerce-svc --port=80 --target-port=80

# 3. Verify 3 Ready endpoints exist
kubectl get pods -n order-system -l app=ecommerce
kubectl get endpointslices -n order-system -l kubernetes.io/service-name=ecommerce-svc

# 4. Trigger and observe the Reconciliation Loop self-healing
POD_TO_KILL=$(kubectl get pods -n order-system -l app=ecommerce \
  -o jsonpath='{.items[0].metadata.name}')
kubectl delete pod "$POD_TO_KILL" -n order-system
kubectl get pods -n order-system -l app=ecommerce
# Expected: A brand-new ecommerce-* Pod is created immediately, keeping 3/3 Running.
```
</div>
