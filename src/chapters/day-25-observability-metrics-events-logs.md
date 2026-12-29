# Day 25: Cluster Observability & Debugging — Metrics Server, Events, Logs & Prometheus/Grafana Concepts

**CKA Exam Domain:** Troubleshooting / Cluster Architecture (30%+ Combined Weight)  
**Online Order System Focus:** Monitoring live CPU/memory spikes with `kubectl top` (Metrics Server), tracing `order-system` Events, reading multi-container and previous logs, and wiring Prometheus `/metrics` scraping for `ecommerce` and `cybercheck`.

---

## Section A: Before You Read — Plain-English Keywords

Before we wire up dashboards and alerts for `order-system`, let us define the three pillars of observability and Kubernetes' built-in monitoring tools in plain English.

| Keyword | Plain-English Meaning |
|---|---|
| **Observability** | How easily you can answer *"Why is `ecommerce` slow or crashing?"* from the outside using **Metrics**, **Logs**, and **Events/Traces**. |
| **Metrics Server** | A lightweight add-on in `kube-system` that collects live CPU and RAM usage from `kubelet` on every Node so `kubectl top` and `HorizontalPodAutoscaler` work. |
| **kubectl top** | The CLI command (`kubectl top nodes`, `kubectl top pods -n order-system`) that shows real-time CPU (millicores) and memory (`Mi`/`Gi`) consumption. |
| **Kubernetes Events** | Short-lived status messages saved in `etcd` (default 1 hour) whenever a Pod is scheduled, pulled, killed, or fails a probe. |
| **stdout / stderr** | Standard output and standard error—the screen streams where containerized apps print logs so `kubelet` and `kubectl logs` can read them. |
| **Prometheus** | An open-source time-series database that **pulls (scrapes)** `/metrics` endpoints from your Pods on a schedule (e.g., every 15 seconds) and stores historical graphs. |
| **Grafana** | A visual dashboard tool that queries Prometheus using **PromQL** to draw CPU, latency, and error-rate charts for your team. |
| **Scrape Annotations** | Labels/annotations like `prometheus.io/scrape: "true"` and `prometheus.io/port: "8080"` that tell Prometheus which Pods to collect metrics from. |
| **--kubelet-insecure-tls** | A common lab/exam flag on Metrics Server when clusters use self-signed kubelet certificates, allowing Metrics Server to talk to `kubelet` without failing TLS checks. |
| **Multi-container Logs** | Reading logs from a specific container (like a `metrics-exporter` sidecar) using `kubectl logs <pod> -c <container-name>`. |

---

## Section B: The Big Picture & Everyday Analogy

Running a cluster without observability is like driving a car at night with a painted-over windshield and no dashboard gauges. You only find out something broke when the engine catches fire.

Picture **flying a commercial airplane (`order-system`)**:

1. **Metrics Server (`kubectl top`) is the live cockpit speedometer and fuel gauge.** It does not remember what happened three days ago, and it does not draw fancy graphs. It tells you **right now**: *"Engine 1 (`ecommerce`) is burning 95% of its memory limit, and Runway 2 (`worker-02`) is at 88% CPU!"* Without Metrics Server, `HorizontalPodAutoscaler` (HPA) is flying blind and cannot autoscale `ecommerce`.
2. **Kubernetes Events (`kubectl get events`) are the cockpit warning lights.** When a landing gear jams (`FailedScheduling`, `OOMKilled`, `Unhealthy` probe), Events flash a timestamped warning for about an hour so you know *what* triggered the problem.
3. **Container Logs (`kubectl logs`) are the flight data recorder's voice transcript.** While Metrics tell you *that* `cybercheck` is slow, Logs tell you *why* (`ERROR: connection to customer-db:5432 timed out`).
4. **Prometheus & Grafana are the airline's ground-control black-box archive.** Metrics Server forgets data after a few seconds; Prometheus scrapes `/metrics` from `ecommerce`, `cybercheck`, and `shipping` every 15 seconds and keeps weeks of history so Grafana can show whether yesterday's 2:00 PM flash sale caused a memory leak.

In our **Online Order System**, combining live `kubectl top` checks, sorted `Events`, `--previous` container logs, and clean Prometheus scrape endpoints lets you catch a creeping memory leak in `ecommerce` *before* it turns into an `OOMKilled` outage.

---

## Section C: Deep-Dive Textbook Walkthrough

Let us walk through how Metrics Server, Events, Logs, and Prometheus work under the hood—and the exact configuration mistakes that break them on the CKA exam.

### 1. Metrics Server vs. Prometheus (Know the Difference!)
Beginners often confuse **Metrics Server** with **Prometheus**, because both deal with CPU and memory numbers:
- **Metrics Server** is **in-memory only** (no disk history). It exists solely to power `kubectl top nodes`, `kubectl top pods`, and `HorizontalPodAutoscaler` (`autoscaling/v2`). It scrapes the `Summary API` exposed by `kubelet` on port `10250`.
- **Prometheus** is a **full time-series database** with PromQL queries, alerting rules, and long-term history. It scrapes HTTP `/metrics` endpoints exposed by your applications (`ecommerce:8080/metrics`, `cybercheck:8081/metrics`) and cluster components (`kube-state-metrics`, `node-exporter`).

If `kubectl top pods -n order-system` returns `error: Metrics API not available`, check `kube-system`:
1. Is the `metrics-server` Deployment running (`kubectl get deploy metrics-server -n kube-system`)?
2. Is its `APIService` (`v1beta1.metrics.k8s.io`) `Available: True` (`kubectl get apiservice v1beta1.metrics.k8s.io`)?
3. Check `kubectl logs -n kube-system -l k8s-app=metrics-server`. In `kubeadm` clusters with self-signed kubelet certs, Metrics Server fails with `x509: cannot validate certificate` unless `--kubelet-insecure-tls` is added to its container `args`.

### 2. Reading Events Like a Detective
`kubectl describe pod` only shows events for *one* Pod. When an entire namespace is acting up, run:

```bash
kubectl get events -n order-system --sort-by='.lastTimestamp'
```

Remember two important facts about Events:
- Events are stored in `etcd` with a **1-hour TTL** by default (<mark class="attn-highlight">Events expire after 1 hour</mark>). If `ecommerce` crashed 3 hours ago, its Event is already gone—which is why production clusters ship Events and Logs to a central store.
- Filter noise with `--field-selector type=Warning` to see only errors (`BackOff`, `FailedScheduling`, `Unhealthy`, `FailedMount`).

### 3. Mastering `kubectl logs` Flags
Apps in Kubernetes must log to **`stdout` and `stderr`**, never only to a hidden file like `/var/log/app.log` inside the container (unless a logging sidecar tails that file and prints it to `stdout`). Essential `kubectl logs` flags for the CKA exam:
- `-p` / `--previous`: Reads logs from the *previous* crashed container instance.
- `-c <container>`: Selects a specific container when a Pod has a sidecar (for example, `ecommerce-api` vs. `metrics-exporter`).
- `--all-containers=true`: Prints logs from every container in the Pod at once.
- `--since=10m` or `--tail=50`: Prevents dumping 100,000 lines when you only need the last few errors.
- `-l app=ecommerce`: Streams logs across **all** Pods matching a label selector.

**The Sidecar Log Streaming Pattern (CKA Classic):** What if a legacy app inside `order-system` *must* write logs to a file like `/var/log/orders/app.log` instead of `stdout`? Mount a shared `emptyDir` volume into both containers and add a lightweight `sidecar` container that streams the file to its own `stdout`:

```yaml
volumes:
  - name: order-logs
    emptyDir: {}
containers:
  - name: legacy-app
    image: busybox:1.36
    command: ["sh", "-c", "while true; do date >> /var/log/orders/app.log; sleep 5; done"]
    volumeMounts:
      - name: order-logs
        mountPath: /var/log/orders
  - name: log-streamer
    image: busybox:1.36
    command: ["sh", "-c", "tail -n+1 -F /var/log/orders/app.log"]
    volumeMounts:
      - name: order-logs
        mountPath: /var/log/orders
        readOnly: true
```

Now `kubectl logs <pod> -n order-system -c log-streamer` exposes the legacy file stream cleanly to `kubectl` and any cluster log collector!

### 4. Prometheus Scraping & Grafana Concepts
To make `ecommerce` and `cybercheck` observable in Prometheus & Grafana:
1. Each Pod exposes a Prometheus-format `/metrics` HTTP endpoint on a declared port (e.g., `8080` or `9113` for an `nginx-prometheus-exporter` sidecar).
2. The Pod template (or Service) includes standard scrape annotations (`prometheus.io/scrape: "true"`, `prometheus.io/port: "9113"`, `prometheus.io/path: "/metrics"`), and Prometheus <mark class="attn-highlight">relabel_configs must rewrite `__address__` to the annotated port</mark>.
3. Grafana connects to Prometheus as a data source and runs PromQL queries like `rate(http_requests_total{namespace="order-system"}[5m])` or `container_memory_working_set_bytes{namespace="order-system"}`.

<div class="callout-interview">
<strong>Hire-Ready Interview Signal:</strong> If an interviewer asks <em>"<code>kubectl top pods</code> fails with <code>Metrics API not available</code>, even though Prometheus is running—why?"</em>, answer: Prometheus does not power <code>kubectl top</code>; the Kubernetes <code>metrics-server</code> Deployment and its <code>v1beta1.metrics.k8s.io</code> APIService do. I would check <code>kubectl get apiservice v1beta1.metrics.k8s.io</code> and <code>kubectl logs -n kube-system -l k8s-app=metrics-server</code> for TLS or readiness failures.
</div>

---

## Section D: Multi-File Code Walkthrough & Connection Map

Let us inspect the **working** observability manifests in `labs/day-25/working/`, showing how `ecommerce` exposes Prometheus metrics via a sidecar exporter, how `Service` named ports align, and how Prometheus discovers and scrapes `order-system`.

### File 1: `00-namespace.yaml`
```yaml
apiVersion: v1
kind: Namespace
metadata:
  name: order-system                     # [LINK A] Shared workload namespace
```

### File 2: `01-ecommerce-observable-deploy.yaml`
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
        app: ecommerce                   # [LINK B] Matched by Service
      annotations:
        prometheus.io/scrape: "true"     # [LINK C] Enables Prometheus scraping
        prometheus.io/port: "9113"       # [LINK C] Matches exporter port
        prometheus.io/path: "/metrics"   # [LINK C] Metrics HTTP path
    spec:
      containers:
        - name: ecommerce-api
          image: nginx:1.27-alpine
          ports:
            - name: http
              containerPort: 8080        # [LINK B] App traffic port
          resources:
            requests:
              cpu: "50m"
              memory: "64Mi"
            limits:
              cpu: "200m"
              memory: "256Mi"
        - name: metrics-exporter         # Sidecar exposing /metrics on :9113
          image: nginx/nginx-prometheus-exporter:1.3.0
          args:
            - --nginx.scrape-uri=http://127.0.0.1:8080/stub_status
          ports:
            - name: metrics
              containerPort: 9113        # [LINK C] Matches annotation port
          resources:
            requests:
              cpu: "20m"
              memory: "32Mi"
            limits:
              cpu: "50m"
              memory: "64Mi"
```

### File 3: `02-ecommerce-svc.yaml`
```yaml
apiVersion: v1
kind: Service
metadata:
  name: ecommerce
  namespace: order-system                # [LINK A]
  labels:
    app: ecommerce
spec:
  type: ClusterIP
  selector:
    app: ecommerce                       # [LINK B] Routes to ecommerce Pods
  ports:
    - name: http
      port: 80
      targetPort: 8080                   # [LINK B] Matches ecommerce-api port
    - name: metrics
      port: 9113
      targetPort: 9113                   # [LINK C] Exposes exporter port
```

### File 4: `03-prometheus-scrape-cm.yaml`
```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: prometheus-order-scrape
  namespace: order-system                # [LINK A]
data:
  prometheus.yml: |
    global:
      scrape_interval: 15s
    scrape_configs:
      - job_name: "order-system-pods"
        kubernetes_sd_configs:
          - role: pod
            namespaces:
              names: ["order-system"]    # [LINK A] Scrapes only order-system
        relabel_configs:
          - source_labels: [__meta_kubernetes_pod_annotation_prometheus_io_scrape]
            action: keep
            regex: "true"                # [LINK C] Keeps annotated Pods
          - source_labels: [__meta_kubernetes_pod_annotation_prometheus_io_path]
            action: replace
            target_label: __metrics_path__
            regex: (.+)                  # [LINK C] Uses /metrics path
          - source_labels:
              - __address__
              - __meta_kubernetes_pod_annotation_prometheus_io_port
            action: replace
            regex: ([^:]+)(?::\d+)?;(\d+)
            replacement: $1:$2
            target_label: __address__    # [LINK C] Rewrites scrape port
```

### The 4 File-Connection Chains Map

Trace these four links to verify how `order-system` Pods, sidecar exporters, Service ports, and Prometheus scrape rules connect:

```text
[00-namespace.yaml]                      [01-ecommerce-observable-deploy.yaml]
  name: order-system      <==[LINK A]==>   metadata.namespace: order-system
                                           labels.app: ecommerce       [LINK B]
                                           prometheus.io/scrape: true  [LINK C]
                                           prometheus.io/port: "9113"  [LINK C]
                                             |
[02-ecommerce-svc.yaml]                      | [LINK B] & [LINK C]
  selector.app: ecommerce <==[LINK B]========+  http :80 -> 8080
  ports[1].targetPort: 9113 <==[LINK C]======+  metrics :9113 -> 9113
                                             |
[03-prometheus-scrape-cm.yaml]               | [LINK A] & [LINK C]
  namespaces: ["order-system"] <==[LINK A]===+
  annotation prometheus.io/scrape <==[LINK C]+
```

---

## Section E: "Review the AI's Code" Audit Challenge

An AI assistant generated `labs/day-25/ai-audit-broken/observability-ai.yaml` to deploy a monitored `cybercheck` Pod and a Prometheus `ConfigMap` for `order-system`. **Hunt for 3 production observability bugs before reading the Answer Key.**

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
      annotations:
        prometheus.io/scrape: "true"
        prometheus.io/port: "9999"
    spec:
      containers:
        - name: cybercheck-api
          image: nginx:1.27-alpine
          ports:
            - containerPort: 8081
          resources:
            limits:
              cpu: "200m"
        - name: metrics-exporter
          image: nginx/nginx-prometheus-exporter:1.3.0
          ports:
            - containerPort: 9113
---
apiVersion: v1
kind: ConfigMap
metadata:
  name: prometheus-cybercheck-scrape
  namespace: order-system
data:
  prometheus.yml: |
    scrape_configs:
      - job_name: "cybercheck"
        kubernetes_sd_configs:
          - role: pod
            namespaces:
              names: ["orders-prod"]
```

### Audit Answer Key (3 Production Bugs Caught)

1. **Bug 1 — Wrong `prometheus.io/port` Annotation (`9999` vs. `9113`):**
   - **Where:** `cybercheck` Pod template sets `prometheus.io/port: "9999"`, while `metrics-exporter` listens on `containerPort: 9113`.
   - **Why it breaks production:** Prometheus tries to scrape `<PodIP>:9999/metrics`, gets `connection refused`, and marks the `cybercheck` target `DOWN` in Grafana.
   - **How to fix it:** Change `prometheus.io/port` to `"9113"`.

2. **Bug 2 — Missing `memory` Requests/Limits on Both Containers (`cybercheck-api` and `metrics-exporter`):**
   - **Where:** `cybercheck-api` only sets `limits.cpu: 200m` (no `memory` request/limit), and `metrics-exporter` has no `resources` block at all.
   - **Why it breaks production:** `kubectl top pods` can still show raw usage, **but** `HorizontalPodAutoscaler` memory percentage targets fail (`unknown` / `missing request for memory`), and an unthrottled exporter leak can OOM-kill other Pods on the Node.
   - **How to fix it:** Add `resources.requests` and `resources.limits` for both `cpu` and `memory` on every container.

3. **Bug 3 — Wrong Namespace in Prometheus `kubernetes_sd_configs` (`orders-prod` vs. `order-system`):**
   - **Where:** `prometheus-cybercheck-scrape` ConfigMap filters `namespaces.names: ["orders-prod"]`.
   - **Why it breaks production:** Our workloads live in `order-system`. Prometheus discovers zero Pods, and Grafana dashboards remain completely blank!
   - **How to fix it:** Change `names: ["orders-prod"]` to `names: ["order-system"]`.

---

## Section F: CKA Exam Speed & Inspection Toolkit

Use these commands to inspect CPU/RAM hogs, sort Events, and extract multi-container logs in seconds on the CKA exam.

### Fast Observability & Debugging Commands

| Goal | Command |
|---|---|
| Find highest-CPU Pod in `order-system` | `kubectl top pods -n order-system --sort-by=cpu` |
| Find highest-RAM Pod across entire cluster | `kubectl top pods -A --sort-by=memory` |
| Check Node CPU/RAM pressure | `kubectl top nodes --sort-by=memory` |
| View sorted Warning events in `order-system` | `kubectl get events -n order-system --field-selector type=Warning --sort-by='.lastTimestamp'` |
| Read logs from a specific container in a multi-container Pod | `kubectl logs <pod> -n order-system -c metrics-exporter` |
| Read crashed container logs before restart | `kubectl logs <pod> -n order-system -c ecommerce-api --previous` |
| Search logs across all `ecommerce` Pods for errors | `kubectl logs -n order-system -l app=ecommerce --all-containers=true \| grep -i error` |
| Check Metrics Server health | `kubectl get apiservice v1beta1.metrics.k8s.io` |

### Fast Exam Output Shortcuts

```bash
alias k=kubectl

# 1. Write the highest-CPU Pod name in order-system to a file (classic CKA task!)
k top pods -n order-system --no-headers --sort-by=cpu | \
  head -n 1 | awk '{print $1}' > /tmp/top-cpu-pod.txt

# 2. Extract only ERROR lines from a Pod's logs in the last 15 minutes
k logs -n order-system -l app=cybercheck --since=15m | \
  grep "ERROR" > /tmp/cybercheck-errors.txt

# 3. Check container-level memory usage (--containers flag)
k top pods -n order-system --containers
```

---

## Section G: End-of-Day CKA Practice Exam Questions (2 Tasks)

Practice using `kubectl top`, `kubectl logs`, and `kubectl get events` inside `order-system` under exam time pressure.

### Task 1: Identify Top Resource Consumers & Warning Events (Target: 6 Minutes)
- **Namespace:** `order-system`
- **Requirements:**
  1. Using `kubectl top`, find the Pod in `order-system` consuming the **most memory** and write only its Pod name to `/tmp/high-mem-pod.txt`.
  2. Using `kubectl top nodes`, find the Node consuming the **most CPU** and write only its Node name to `/tmp/high-cpu-node.txt`.
  3. Capture all `Warning` events in `order-system` sorted by `.lastTimestamp` into `/tmp/order-warnings.txt`.

### Task 2: Extract Multi-Container Sidecar Logs & Fix Scrape Annotation (Target: 7 Minutes)
- **Namespace:** `order-system`
- **Setup:** Apply `labs/day-25/ai-audit-broken/observability-ai.yaml`.
- **Requirements:**
  1. Read the logs of specifically the `metrics-exporter` container inside the `cybercheck` Pod and save the last 20 lines to `/tmp/exporter-logs.txt`.
  2. Fix the `prometheus.io/port` annotation on the `cybercheck` Deployment so it matches the `metrics-exporter` port (`9113`).
  3. Fix the `prometheus-cybercheck-scrape` ConfigMap so `kubernetes_sd_configs` watches `order-system` instead of `orders-prod`.

---

### Solution & Verification

<div class="callout-solution">
<strong>Task 1 Solution & Verification:</strong>

```bash
# 1. Highest-memory Pod in order-system
kubectl top pods -n order-system --no-headers --sort-by=memory | \
  head -n 1 | awk '{print $1}' > /tmp/high-mem-pod.txt
cat /tmp/high-mem-pod.txt

# 2. Highest-CPU Node in the cluster
kubectl top nodes --no-headers --sort-by=cpu | \
  head -n 1 | awk '{print $1}' > /tmp/high-cpu-node.txt
cat /tmp/high-cpu-node.txt

# 3. Sorted Warning events in order-system
kubectl get events -n order-system --field-selector type=Warning \
  --sort-by='.lastTimestamp' > /tmp/order-warnings.txt
cat /tmp/order-warnings.txt
```
</div>

<div class="callout-solution">
<strong>Task 2 Solution & Verification:</strong>

```bash
# 1. Read logs from the metrics-exporter sidecar container
POD=$(kubectl get pods -n order-system -l app=cybercheck \
  -o jsonpath='{.items[0].metadata.name}')
kubectl logs "$POD" -n order-system -c metrics-exporter --tail=20 > /tmp/exporter-logs.txt

# 2. Patch prometheus.io/port annotation on cybercheck Deployment (9999 -> 9113)
kubectl patch deploy cybercheck -n order-system --type='json' \
  -p='[{"op":"replace",
  "path":"/spec/template/metadata/annotations/prometheus.io~1port",
  "value":"9113"}]'

# 3. Fix namespace in prometheus-cybercheck-scrape ConfigMap
kubectl get cm prometheus-cybercheck-scrape -n order-system -o yaml | \
  sed 's/orders-prod/order-system/g' | kubectl apply -f -

# Verify both fixes
kubectl get deploy cybercheck -n order-system \
  -o jsonpath='{.spec.template.metadata.annotations}'; echo ""
kubectl get cm prometheus-cybercheck-scrape -n order-system -o yaml | grep -A 2 "names:"
```
</div>
