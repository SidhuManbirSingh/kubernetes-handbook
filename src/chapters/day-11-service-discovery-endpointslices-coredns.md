# Day 11: Service Discovery — ClusterIP, NodePort, LoadBalancer, Headless Services, EndpointSlices & CoreDNS

**CKA Exam Domain:** Services & Networking (20%)  
**Online Order System Focus:** How `ecommerce` (`:80 -> 8080`), `cybercheck` (`:80 -> 8081`), `shipping` (`:80 -> 8082`), and headless `customer-db-headless` (`:5432`) discover and route traffic to each other inside `order-system` via `EndpointSlices`, `kube-proxy`, and `CoreDNS`.

---

## Section A: Before You Read — Plain-English Keywords

Before we trace a single DNS lookup or packet across `order-system`, let us define every service-discovery term in plain English.

| Keyword | Plain-English Meaning |
|---|---|
| **Service** | A permanent virtual IP address and DNS name in front of a changing group of Pods. Pods come and go; the Service stays fixed. |
| **ClusterIP** | The default Service type. It gives your app an internal-only virtual IP reachable from inside the cluster (such as `cybercheck-svc:80`). |
| **NodePort** | Exposes a Service on a static port (`30000–32767`) on **every** Worker Node's IP address so external traffic can enter the cluster. |
| **LoadBalancer** | Asks the cloud provider (AWS, GCP, Azure) to provision an external load balancer that forwards internet traffic to your Service's `NodePort`. |
| **ExternalName** | A Service that maps a Kubernetes DNS name to an external hostname via a DNS `CNAME` record (such as `creditcard-api` -> `api.payments.example.com`) with no ClusterIP or proxying. |
| **Headless Service** | A Service with `clusterIP: None`. Instead of load-balancing behind one virtual IP, DNS returns the **direct Pod IP addresses** (used by `customer-db-headless`). |
| **EndpointSlice** | The live address book Kubernetes maintains for every Service, listing the exact `PodIP:targetPort` pairs of all **Ready** matching Pods. |
| **kube-proxy** | The network agent on every Worker Node that watches Services and `EndpointSlices`, writing `iptables`, `IPVS`, or `nftables` rules to forward traffic. |
| **CoreDNS** | The cluster's internal DNS server (running in `kube-system`) that translates names like `shipping-svc` into the Service's virtual IP. |
| **FQDN** | "Fully Qualified Domain Name." Every Service gets `<svc>.<namespace>.svc.cluster.local` (for example, `shipping-svc.order-system.svc.cluster.local`). |
| **Readiness Gate / Probe** | A health check on a Pod. If a Pod fails its Readiness Probe, Kubernetes removes its IP from the `EndpointSlice` until it recovers. |
| **externalTrafficPolicy** | Controls how `NodePort`/`LoadBalancer` routes traffic: `Cluster` (default, may hop across nodes) vs. `Local` (keeps client IP, only local Pods). |

---

## Section B: The Big Picture & Everyday Analogy

In Kubernetes, Pod IP addresses are temporary. If `cybercheck` crashes and restarts on a different Worker Node, its IP changes from `10.244.1.12` to `10.244.2.19`. You could never hardcode Pod IPs inside `ecommerce`.

Think of Kubernetes Service Discovery like a **large corporate office building**:

1. **Pod IPs are Hot-Desking Employees.** Every morning, employees sit at different desks. Nobody memorizes desk numbers.
2. **A `ClusterIP` Service (`cybercheck-svc`) is an Internal Department Extension.** You dial extension `cybercheck-svc:80`, and the automated receptionist (`kube-proxy`) checks the live directory (`EndpointSlice`) to ring an employee who is currently at their desk and ready to work.
3. **A `NodePort` Service (`30080`) is a Public Lobby Phone.** Every building entrance (Worker Node) has a phone at port `30080` that connects directly to the `ecommerce-svc` extension.
4. **A `LoadBalancer` Service is a Toll-Free Cloud Receptionist.** It sits outside on the internet and distributes customer calls evenly across the lobby phones (`NodePort`s).
5. **A `Headless Service` (`customer-db-headless`, `clusterIP: None`) is a Direct-Dial Directory.** Databases like `customer-db` do not want random load balancing—`ecommerce` needs to reach the exact primary Pod `customer-db-0`. A Headless Service skips the virtual IP and hands back `customer-db-0`'s direct IP.
6. **`CoreDNS` is the Company Phonebook.** When `ecommerce` asks *"What is `shipping-svc`?"*, `CoreDNS` reads the `order-system` phonebook and returns the `ClusterIP` instantly.

---

## Section C: Deep-Dive Textbook Walkthrough

Let us trace what happens when `ecommerce` calls `cybercheck-svc:80` and `customer-db-0.customer-db-headless:5432` inside `order-system`.

### 1. The Five Service Patterns Compared

| Service Type | Reachable From | Virtual IP? | Typical Use in `order-system` |
|---|---|---|---|
| **`ClusterIP`** | Inside cluster only | Yes | `cybercheck-svc` (`:80 -> 8081`), `shipping-svc` (`:80 -> 8082`) |
| **`NodePort`** | Inside cluster + `<NodeIP>:<30000-32767>` | Yes | Lab/on-prem external access to `ecommerce-svc` (`:30080`) |
| **`LoadBalancer`** | Internet via cloud LB + `NodePort` + `ClusterIP` | Yes | Production external entry point |
| **`ExternalName`** | Inside cluster (DNS `CNAME` alias) | **No** | Alias `creditcard-api` to `api.payments.example.com` |
| **`Headless` (`clusterIP: None`)** | Inside cluster (direct Pod IPs) | **No** | `customer-db-headless` (`:5432`), `inventory-db-headless` (`:5432`) |

Note on **`ExternalName`**: it has no `selector` and creates no `EndpointSlice`. When `cybercheck` resolves `creditcard-api.order-system.svc.cluster.local`, `CoreDNS` simply returns a `CNAME` pointing to `spec.externalName`. This lets you swap an external SaaS hostname without redeploying application code.

### 2. How `EndpointSlices` and `kube-proxy` Modes Route Traffic
When you create `cybercheck-svc` with `selector: app: cybercheck`, Kubernetes does **not** route to the `Deployment` object. Instead, the EndpointSlice controller watches all Pods in `order-system` with label `app: cybercheck`:
1. Only Pods that are **Running** and passing their **Readiness Probe** are marked `Ready: true` in the `EndpointSlice`.
2. Every Worker Node's `kube-proxy` watches that `EndpointSlice` and programs Linux kernel packet-forwarding rules using one of three proxy modes:
   - **`iptables` (classic default):** Writes sequential Netfilter rules. Simple and ubiquitous, but slows down at massive scale (thousands of Services) because packets walk a linear chain (`O(n)`).
   - **`IPVS` (IP Virtual Server):** Uses kernel hash tables (`O(1)` lookup) and supports advanced load-balancing algorithms (least-connection, weighted round-robin).
   - **`nftables` (modern Linux successor):** Replaces legacy `iptables` with a faster, atomic kernel packet-filtering framework (`O(1)` map lookups and cleaner incremental updates without rewriting entire rule tables).
3. When `ecommerce` sends a packet to `cybercheck-svc`'s `ClusterIP` (`10.96.45.10:80`), the kernel intercepts the packet on the node and rewrites the destination (DNAT) to one of the Ready Pod IPs (`10.244.2.19:8081`).

Why `EndpointSlices` instead of the older `Endpoints` object? In large clusters with thousands of Pods behind one Service, a single `Endpoints` object became huge and slow to sync. `EndpointSlices` split endpoints into smaller chunks (up to 100 endpoints per slice) and support dual-stack IPv4/IPv6.

### 3. How `CoreDNS` Works (`Corefile`, Service FQDNs & Pod DNS)
`CoreDNS` runs as a Deployment in `kube-system` behind the `kube-dns` Service (`10.96.0.10`), configured by the **`coredns` ConfigMap** (`Corefile`):

```text
.:53 {
    errors
    health
    kubernetes cluster.local in-addr.arpa ip6.arpa {
       pods insecure
       fallthrough in-addr.arpa ip6.arpa
    }
    forward . /etc/resolv.conf   # Sends external domains upstream
    cache 30                     # Caches answers for 30s
    loop                         # Detects forwarding loops
    reload                       # Auto-reloads ConfigMap edits
}
```

Inside every Pod in `order-system`, `kubelet` writes `/etc/resolv.conf` pointing to `10.96.0.10`, along with a `search` list:
```text
nameserver 10.96.0.10
search order-system.svc.cluster.local svc.cluster.local cluster.local
options ndots:5
```
Because of that `search` list and the `CoreDNS` `kubernetes` plugin, two standard DNS record formats exist across the cluster:
- **Service FQDN (`<svc>.<ns>.svc.cluster.local`):**
  - **Same namespace (`order-system` -> `order-system`):** `ecommerce` can simply call `http://cybercheck-svc:80` or `http://shipping-svc:80`. CoreDNS expands `cybercheck-svc` to `cybercheck-svc.order-system.svc.cluster.local`.
  - **Cross-namespace (`monitoring` -> `order-system`):** A Pod in `monitoring` calling `cybercheck-svc` alone will fail, because its search path checks `monitoring.svc.cluster.local`! <mark class="attn-highlight">Cross-namespace calls require &lt;svc&gt;.&lt;namespace&gt;</mark> or the full FQDN `cybercheck-svc.order-system.svc.cluster.local`.
- **Pod DNS (`<pod-ip-dashed>.<ns>.pod.cluster.local`):** Every Pod also gets an automatic A record by replacing dots in its IP with dashes. For example, a Pod at `10.244.2.19` in `order-system` resolves at `10-244-2-19.order-system.pod.cluster.local`.

### 4. Headless Services (`clusterIP: None`) and StatefulSet DNS
When `customer-db-headless` sets `clusterIP: None`, `kube-proxy` does not create a virtual IP. Instead, `CoreDNS` returns **A records** directly for each matching Pod:
- Querying `customer-db-headless.order-system.svc.cluster.local` returns all Ready `customer-db` Pod IPs.
- Pairing `customer-db-headless` with a `StatefulSet` whose `spec.serviceName: customer-db-headless` gives every Pod a permanent DNS name:
  - `customer-db-0.customer-db-headless.order-system.svc.cluster.local`
  - `customer-db-1.customer-db-headless.order-system.svc.cluster.local`

### 5. `NodePort` and `externalTrafficPolicy`
Every `NodePort` Service opens a port in the range **`30000–32767`** on all Worker Nodes:
- **`externalTrafficPolicy: Cluster` (default):** Traffic arriving on `node-1:30080` can be forwarded to an `ecommerce` Pod on `node-2`. This spreads load evenly, but the Pod sees `node-1`'s IP instead of the real client IP (due to SNAT).
- **`externalTrafficPolicy: Local`:** Traffic arriving on `node-1:30080` only goes to `ecommerce` Pods running on `node-1`, preserving the original client IP—but if `node-1` has zero `ecommerce` Pods, that node drops the request.

<div class="callout-interview">
<strong>Hire-Ready Interview Signal:</strong> If an interviewer asks <em>"A Service exists and Pods are Running, but curling the Service IP times out or returns Connection Refused—how do you debug it in 60 seconds?"</em>, walk through the chain:

(1) Run <code>kubectl get endpointslices -n order-system</code> to see if any Ready Pod IPs are registered. (2) If empty, check whether <code>Service.spec.selector</code> matches <code>Pod.metadata.labels</code> or whether the Pod is failing its <code>readinessProbe</code>. (3) If endpoints exist, verify <code>Service.spec.ports[].targetPort</code> matches the actual container listening port (<code>ss -tlnp</code>) and test DNS with <code>nslookup</code>.
</div>

---

## Section D: Multi-File Code Walkthrough & Connection Map

Let us inspect the split manifests for all five Online Order System services inside `labs/day-11/working/`. Every line stays within 84 characters.

### File 1: `00-namespace.yaml`
```yaml
apiVersion: v1
kind: Namespace
metadata:
  name: order-system          # [LINK A] Shared DNS scope for all services
```

### File 2: `01-cybercheck-clusterip.yaml`
```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: cybercheck
  namespace: order-system
spec:
  replicas: 2
  selector:
    matchLabels:
      app: cybercheck
  template:
    metadata:
      labels:
        app: cybercheck       # [LINK B] Matched by cybercheck-svc selector
    spec:
      containers:
        - name: cybercheck-api
          image: nginx:1.27-alpine
          ports:
            - containerPort: 8081  # [LINK C] Port inside Pod
---
apiVersion: v1
kind: Service
metadata:
  name: cybercheck-svc        # DNS: cybercheck-svc.order-system.svc...
  namespace: order-system
spec:
  type: ClusterIP             # Internal-only virtual IP
  selector:
    app: cybercheck           # [LINK B] Matches Pod labels
  ports:
    - name: http
      port: 80                # Callers dial cybercheck-svc:80
      targetPort: 8081        # [LINK C] Forwards to containerPort 8081
```

### File 3: `02-shipping-clusterip.yaml`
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
        app: shipping         # [LINK B2] Matched by shipping-svc selector
    spec:
      containers:
        - name: shipping-api
          image: nginx:1.27-alpine
          ports:
            - containerPort: 8082  # [LINK C2] Port inside Pod
---
apiVersion: v1
kind: Service
metadata:
  name: shipping-svc          # DNS: shipping-svc.order-system.svc...
  namespace: order-system
spec:
  type: ClusterIP
  selector:
    app: shipping             # [LINK B2] Matches Pod labels
  ports:
    - name: http
      port: 80                # Callers dial shipping-svc:80
      targetPort: 8082        # [LINK C2] Forwards to containerPort 8082
```

### File 4: `03-ecommerce-nodeport.yaml`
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
        app: ecommerce        # [LINK B3] Matched by ecommerce-svc selector
    spec:
      containers:
        - name: ecommerce-api
          image: nginx:1.27-alpine
          ports:
            - containerPort: 8080  # [LINK C3] Port inside Pod
---
apiVersion: v1
kind: Service
metadata:
  name: ecommerce-svc
  namespace: order-system
spec:
  type: NodePort              # Exposes :30080 on every Worker Node
  selector:
    app: ecommerce            # [LINK B3] Matches Pod labels
  ports:
    - name: http
      port: 80
      targetPort: 8080        # [LINK C3] Forwards to containerPort 8080
      nodePort: 30080         # Valid range: 30000-32767
```

### File 5: `04-customer-db-headless.yaml`
```yaml
apiVersion: v1
kind: Service
metadata:
  name: customer-db-headless  # [LINK D] Referenced by StatefulSet serviceName
  namespace: order-system
spec:
  clusterIP: None             # Headless: DNS returns direct Pod IPs
  selector:
    app: customer-db          # [LINK D2] Matches StatefulSet Pod labels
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
spec:
  serviceName: customer-db-headless  # [LINK D] Grants per-Pod DNS names
  replicas: 1
  selector:
    matchLabels:
      app: customer-db
  template:
    metadata:
      labels:
        app: customer-db      # [LINK D2] Registered in EndpointSlice
    spec:
      containers:
        - name: postgres
          image: postgres:16-alpine
          ports:
            - containerPort: 5432
          env:
            - name: POSTGRES_PASSWORD
              value: "demo-pass-only"
```

### The 4 File-Connection Chains Map

Trace how Services, Ports, Headless DNS, and CoreDNS link together across all five files using our 4 File-Connection Chains:

```text
[1] Traffic (Service Selector -> Pod Labels -> EndpointSlice -> targetPort):
  cybercheck-svc (app: cybercheck) ==[B]==>  cybercheck Pods (:80 -> 8081)
  shipping-svc   (app: shipping)   ==[B2]==> shipping Pods   (:80 -> 8082)
  ecommerce-svc  (app: ecommerce)  ==[B3]==> ecommerce Pods  (:80 -> 8080, NP 30080)
  [customer-db-headless: clusterIP: None] <==[D]== [StatefulSet.serviceName]
    CoreDNS A record:
      customer-db-0.customer-db-headless.order-system.svc.cluster.local

[2] Config/Secret (CoreDNS Scope):
  [00-namespace.yaml: order-system]
    Inside order-system:  "cybercheck-svc:80" resolves via search domain
    Outside order-system: "cybercheck-svc.order-system.svc.cluster.local:80"

[3] Storage (StatefulSet Persistence):
  customer-db mounts pg-data (fast-ssd) on /var/lib/postgresql/data (Day 8)

[4] Identity (Namespace Isolation):
  [00-namespace.yaml] -> order-system (shared boundary for Deployments, STS & SVCs)
```

---

## Section E: "Review the AI's Code" Audit Challenge

An AI coding assistant generated `labs/day-11/ai-audit-broken/services-ai-pr.yaml` to expose `ecommerce`, `shipping`, and `customer-db-headless` in `order-system`. **Find 3 subtle production bugs before reading the Answer Key.**

```yaml
apiVersion: v1
kind: Service
metadata:
  name: ecommerce-svc
  namespace: order-system
spec:
  type: NodePort
  selector:
    app: ecommerce
  ports:
    - port: 80
      targetPort: 8080
      nodePort: 8080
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
      targetPort: 8080
---
apiVersion: v1
kind: Service
metadata:
  name: customer-db-headless
  namespace: order-system
spec:
  clusterIP: None
  selector:
    app: customer
  ports:
    - port: 5432
      targetPort: 5432
```

### Audit Answer Key (3 Production Bugs Caught)

1. **Bug 1 — Invalid `nodePort: 8080` Outside `30000–32767`:**
   - **Where:** `ecommerce-svc` sets `type: NodePort` with `nodePort: 8080`.
   - **Why it breaks production:** Kubernetes reserves `30000–32767` for `NodePort`s. The API Server immediately rejects `ecommerce-svc` on `kubectl apply` with `provided port is not in the valid range`.
   - **How to catch it fast:** Run `kubectl apply --dry-run=server -f services-ai-pr.yaml` or check the error (`The range of valid ports is 30000-32767`).

2. **Bug 2 — Port Mismatch on `shipping-svc` (`targetPort: 8080` vs. `8082`):**
   - **Where:** `shipping-svc` forwards to `targetPort: 8080`, whereas `shipping` listens on `containerPort: 8082`.
   - **Why it breaks production:** `shipping-svc` applies cleanly and even populates its `EndpointSlice` with Pod IPs, so `kubectl get svc` looks healthy—yet every request from `ecommerce` to `shipping-svc:80` fails with `Connection refused` because nothing listens on `8080` inside `shipping`.
   - **How to catch it fast:** Run `kubectl describe svc shipping-svc -n order-system` and compare `TargetPort` (`8080`) against `kubectl get deploy shipping -n order-system -o yaml` (`containerPort: 8082`).

3. **Bug 3 — Headless Selector Typo (`app: customer` vs. `app: customer-db`):**
   - **Where:** `customer-db-headless` selects `app: customer`, while `customer-db` Pods carry `app: customer-db`.
   - **Why it breaks production:** The `EndpointSlice` for `customer-db-headless` stays empty, so `CoreDNS` returns `NXDOMAIN` when `ecommerce` looks up `customer-db-headless.order-system.svc.cluster.local`.
   - **How to catch it fast:** Run `kubectl get endpointslices -n order-system -l kubernetes.io/service-name=customer-db-headless` and verify whether any addresses are listed.

---

## Section F: CKA Exam Speed & Inspection Toolkit

Service & Networking questions make up 20% of the CKA exam. Keep these fast inspection and imperative commands ready.

### Fast Service Discovery & DNS Debugging Commands

| Goal | Command |
|---|---|
| List all Services with types, ClusterIPs & ports | `kubectl get svc -n order-system` |
| List EndpointSlices for all Services in `order-system` | `kubectl get endpointslices -n order-system` |
| Check a Service's selector, TargetPort & Endpoints | `kubectl describe svc cybercheck-svc -n order-system` |
| Test DNS resolution from a temporary Pod | `kubectl run dns-test --image=busybox:1.28 --rm -it --restart=Never -n order-system -- nslookup cybercheck-svc` |
| Test HTTP connectivity to a Service from inside cluster | `kubectl run curl-test --image=curlimages/curl --rm -it --restart=Never -n order-system -- curl -sI http://cybercheck-svc` |
| Inspect `CoreDNS` Pods and ConfigMap (`Corefile`) | `kubectl get pods -n kube-system -l k8s-app=kube-dns` |
| View `CoreDNS` Corefile configuration | `kubectl get cm coredns -n kube-system -o yaml` |
| Check `kube-proxy` mode (`iptables`/`ipvs`/`nftables`) | `kubectl get cm kube-proxy -n kube-system -o yaml \| grep mode` |
| Create a `ClusterIP` Service imperatively | `kubectl expose deploy cybercheck -n order-system --name=cybercheck-svc --port=80 --target-port=8081` |
| Create a `NodePort` Service imperatively | `kubectl create svc nodeport ecommerce-svc -n order-system --tcp=80:8080 --node-port=30080` |
| Create an `ExternalName` Service imperatively | `kubectl create svc externalname creditcard-api -n order-system --external-name=api.payments.example.com` |

**Imperative Trap:** <mark class="attn-highlight">kubectl create svc nodeport sets selector: app=&lt;svc-name&gt;</mark> (here `app: ecommerce-svc`), which will **not** match Pods labeled `app: ecommerce`! Either use `kubectl expose deploy ecommerce` or patch the selector after creating it.

---

## Section G: End-of-Day CKA Practice Exam Questions (2 Tasks)

Solve both tasks inside `order-system` on your practice cluster before checking the solutions.

### Task 1: Expose `shipping` & `ecommerce` and Verify `EndpointSlices` (Target: 7 Minutes)
- **Namespace:** `order-system` (create if missing).
- **Requirements:**
  1. Create a Deployment named `shipping` in `order-system` with `2` replicas, image `nginx:1.27-alpine`, and container port `8082`.
  2. Expose `shipping` with a `ClusterIP` Service named `shipping-svc` on port `80` targeting `8082`.
  3. Create a Deployment named `ecommerce` in `order-system` with `2` replicas, image `nginx:1.27-alpine`, and container port `8080`.
  4. Expose `ecommerce` with a `NodePort` Service named `ecommerce-svc` on port `80` targeting `8080`, using `nodePort: 30080`.
  5. Verify both `EndpointSlices` show `2` ready endpoints.

### Task 2: `CoreDNS` Lookup & Headless Service Verification (Target: 6 Minutes)
- **Namespace:** `order-system`.
- **Requirements:**
  1. Create a Headless Service (`clusterIP: None`) named `customer-db-headless` in `order-system` selecting `app: customer-db` on port `5432`.
  2. Run a temporary `busybox:1.28` Pod in `order-system` to resolve `shipping-svc.order-system.svc.cluster.local` via `nslookup` and save the output to `/tmp/day11-dns.txt`.
  3. Inspect `CoreDNS` in `kube-system` and confirm at least 1 `coredns` Pod is `Running`.

---

### Solution & Verification

<div class="callout-solution">
<strong>Task 1 Solution & Verification:</strong>

```bash
kubectl create ns order-system --dry-run=client -o yaml | kubectl apply -f -

# 1. Create shipping Deployment and ClusterIP Service shipping-svc
kubectl create deploy shipping -n order-system \
  --image=nginx:1.27-alpine --replicas=2 --port=8082
kubectl expose deploy shipping -n order-system \
  --name=shipping-svc --port=80 --target-port=8082

# 2. Create ecommerce Deployment and NodePort Service ecommerce-svc (30080)
kubectl create deploy ecommerce -n order-system \
  --image=nginx:1.27-alpine --replicas=2 --port=8080
kubectl expose deploy ecommerce -n order-system \
  --name=ecommerce-svc --type=NodePort --port=80 --target-port=8080 \
  --dry-run=client -o yaml | \
  sed 's/targetPort: 8080/targetPort: 8080\n    nodePort: 30080/' | \
  kubectl apply -f -

# 3. Wait for Pods and verify EndpointSlices
kubectl rollout status deploy/shipping -n order-system
kubectl rollout status deploy/ecommerce -n order-system
kubectl get svc,endpointslices -n order-system
```
</div>

<div class="callout-solution">
<strong>Task 2 Solution & Verification:</strong>

```bash
# 1. Create Headless Service customer-db-headless
cat <<'EOF' | kubectl apply -f -
apiVersion: v1
kind: Service
metadata:
  name: customer-db-headless
  namespace: order-system
spec:
  clusterIP: None
  selector:
    app: customer-db
  ports:
    - name: postgres
      port: 5432
      targetPort: 5432
EOF

# 2. Run nslookup from a temporary busybox Pod and save to /tmp/day11-dns.txt
kubectl run dns-test -n order-system --image=busybox:1.28 --rm -i --restart=Never -- \
  nslookup shipping-svc.order-system.svc.cluster.local > /tmp/day11-dns.txt
cat /tmp/day11-dns.txt

# 3. Verify CoreDNS Pods in kube-system
kubectl get pods -n kube-system -l k8s-app=kube-dns
```
</div>
