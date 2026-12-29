# Day 23: Networking Troubleshooting Playbook — CoreDNS, Empty Endpoints, Blocked NetworkPolicies & 502s

**CKA Exam Domain:** Troubleshooting / Services & Networking (50% Combined Weight)  
**Online Order System Focus:** Tracing and fixing blocked CoreDNS (`:53`) `NetworkPolicy` rules on `cybercheck`, empty `EndpointSlices` on `shipping`, and `502 Bad Gateway` / `Connection refused` `targetPort` mismatches on `ecommerce` inside `order-system`.

---

## Section A: Before You Read — Plain-English Keywords

Before we trace broken packets across `order-system`, let us define every Kubernetes networking failure term in plain English.

| Keyword | Plain-English Meaning |
|---|---|
| **CoreDNS** | The cluster's internal phonebook in `kube-system`. It translates friendly names like `cybercheck.order-system.svc.cluster.local` into a `Service` ClusterIP. |
| **Port 53 (UDP & TCP)** | The network port used by DNS. If a `NetworkPolicy` blocks egress to port `53`, Pods cannot look up *any* service name—even inside their own namespace. |
| **Service (ClusterIP)** | A virtual, stable front-desk IP address for a group of Pods. The Service itself does not run code; `kube-proxy` forwards traffic to healthy Pod IPs. |
| **EndpointSlices / Endpoints** | The live list of healthy Pod IPs sitting behind a `Service`. `Endpoints` is deprecated in K8s v1.33+ in favor of `EndpointSlices`; if `<none>` (empty), every request to that Service immediately fails. |
| **targetPort** | The port *inside* the container where your app actually listens (e.g., `8080` for `ecommerce`, `8081` for `cybercheck`, `8082` for `shipping`). |
| **502 Bad Gateway** | An Ingress or Gateway error meaning *"I reached the backend Pod, or tried to, but it closed the connection or spoke the wrong protocol."* Often caused by a wrong `targetPort`. |
| **Connection Refused** | You reached the right IP address, but nothing is listening on that port inside the container (for example, `Service` sends to `80` while `ecommerce` listens on `8080`). |
| **Connection Timed Out** | Packets vanished into a black hole with zero reply—the classic signature of a `NetworkPolicy` silently dropping traffic. |
| **NetworkPolicy** | A Pod-level firewall. As soon as *any* `NetworkPolicy` selects a Pod for `Egress` or `Ingress`, everything not explicitly allowed is **denied**. |
| **kube-proxy** | The network traffic cop on every Worker Node that programs `iptables` or `IPVS` rules to route `Service` IPs to `EndpointSlice` Pod IPs. |
| **CNI Plugin (`/etc/cni/net.d/`)** | The Container Network Interface plugin (such as Calico, Cilium, or Flannel) that assigns every Pod an IP address and enforces `NetworkPolicies`. Missing CNI config leaves Nodes `NotReady` and Pods stuck in `ContainerCreating`. |
| **Gateway / HTTPRoute / Ingress** | North-South HTTP routers that map external paths (like `/api/orders`) to internal `Services`. Misconfigured `parentRefs`, `ingressClassName`, or `backendRefs` ports cause `404`, `502`, or `503` errors. |
| **ephemeral debug pod** | A temporary Pod (like `busybox` or `nicolaka/netshoot`) launched with `kubectl run` to test DNS (`nslookup`) and HTTP (`wget`/`curl`) from inside `order-system`. |

---

## Section B: The Big Picture & Everyday Analogy

Networking bugs feel mysterious because a Pod can show `Running (1/1 Ready)` while customers see `502 Bad Gateway` errors. The secret to fast debugging is separating **Name Lookup (DNS)**, **Phonebook Routing (Endpoints)**, **Firewall Rules (NetworkPolicy)**, and **Door Numbers (targetPort)**.

Picture **calling a restaurant (`cybercheck`) from an office building (`ecommerce`)**:

1. **CoreDNS (`:53`) is the directory operator.** When `ecommerce` tries to call `http://cybercheck`, it first asks the operator (`CoreDNS` in `kube-system`): *"What is `cybercheck`'s phone number?"* If a strict security guard (`NetworkPolicy` with `Egress` rules) forgot to allow calls to the operator on extension `53`, `ecommerce` never even gets the phone number (`Try again` / `Temporary failure in name resolution`).
2. **Endpoints / EndpointSlices are the active extension list.** Suppose the operator gives you `10.96.45.12` (the `Service` ClusterIP). If the receptionist's `selector` says `app: shiping` (typo!) instead of `app: shipping`, the extension list (`EndpointSlices`) is **empty**. You dial the main number and hear an instant dead-line click (`Connection refused` / `No endpoints available`).
3. **NetworkPolicy is the hallway security guard.** Even when the phone number and extension list are right, an `Ingress` or `Egress` `NetworkPolicy` can silently drop every packet at the door. Unlike a wrong port (which fails *immediately* with `Connection refused`), a `NetworkPolicy` block hangs silently until your request hits **`Connection timed out`**.
4. **`targetPort` is the exact office door number.** The `ecommerce` `Service` accepts calls on front-desk port `80` and forwards them to container door `8080`. If an AI assistant accidentally sets `targetPort: 80` when the unprivileged container only listens on `8080`, `Ingress` hits a locked door and returns **`502 Bad Gateway`** to the user.

In our **Online Order System**, `ecommerce` (`:80 -> 8080`) calls `cybercheck` (`:80 -> 8081`) and `shipping` (`:80 -> 8082`), which in turn talk to `customer-db` (`:5432`) and `inventory-db` (`:5432`). Tracing these four hops in order turns any "the network is broken!" panic into a 2-minute fix.

---

## Section C: Deep-Dive Textbook Walkthrough

Never guess at Kubernetes networking—test it layer by layer from the inside out. Here is the exact 4-step diagnostic workflow used by senior SREs and top CKA scorers.

### 1. Layer 1: Verify `EndpointSlices` (Does the Service Match Any Pods?)
Before touching DNS or firewalls, run:

```bash
kubectl get endpointslices -n order-system
# Legacy (deprecated in K8s v1.33+): kubectl get endpoints -n order-system
```

If `EndpointSlices` shows no endpoints for `shipping-svc`, <mark class="attn-highlight">empty EndpointSlices = selector mismatch or non-Ready Pods</mark>—**stop looking at CoreDNS and NetworkPolicies**:
- **Label mismatch:** The `Service.spec.selector` (e.g., `app: shipping-v1`) does not match `Pod.metadata.labels` (e.g., `app: shipping`).
- **Pods are not `Ready`:** If a Pod is `CrashLoopBackOff` or failing its `readinessProbe`, Kubernetes removes its IP from `EndpointSlices` so traffic is not sent to a broken Pod.

### 2. Layer 2: Verify `targetPort` (Is the App Listening on That Port?)
If `EndpointSlices` has Pod IPs, check that `Service.spec.ports[*].targetPort` matches `Pod.spec.containers[*].ports[*].containerPort` (and what the process inside the container is *actually* bound to!).
- `ecommerce` listens on `8080`, `cybercheck` on `8081`, and `shipping` on `8082`.
- If `Service` has `targetPort: 80` while the container listens on `8080`, direct `PodIP:8080` works, `ServiceIP:80` returns `Connection refused`, and an `Ingress` in front of that Service returns **`502 Bad Gateway`**.

### 3. Layer 3: Verify CoreDNS (`kube-system` + Port `53` Egress)
Test DNS from inside a Pod in `order-system`:

```bash
kubectl run net-test -n order-system --rm -it --restart=Never \
  --image=busybox:1.36 -- \
  nslookup cybercheck.order-system.svc.cluster.local
```

If `nslookup` hangs and times out (`connection timed out; no servers could be reached`), check these four CoreDNS causes:
1. **Are `coredns` Pods running and scaled above `0`?** Run `kubectl get deploy,pods -n kube-system -l k8s-app=kube-dns` and verify `kubectl get svc,ep kube-dns -n kube-system` has ready endpoints. If `coredns` was scaled to `0`, run `kubectl scale deploy coredns -n kube-system --replicas=2`.
2. **Broken `Corefile` ConfigMap or forwarding loop:** Run `kubectl logs -n kube-system -l k8s-app=kube-dns`. If `coredns` is in `CrashLoopBackOff` with `plugin/loop: Loop ... detected` or a syntax error, inspect `kubectl get cm coredns -n kube-system -o yaml` and fix the invalid directive or `forward . /etc/resolv.conf` loop.
3. **Is a `NetworkPolicy` blocking UDP/TCP port `53`?** Whenever you create an `Egress` `NetworkPolicy` in `order-system` (for example, locking down `cybercheck` so it only talks to `customer-db:5432`), Kubernetes immediately **blocks DNS** unless you explicitly allow <mark class="attn-highlight">UDP and TCP port `53` to `kube-system` (`k8s-app: kube-dns`)</mark>!
4. **Is `kube-proxy` healthy?** If Pod-to-Pod IPs work but **every** `ClusterIP` Service (including `10.96.0.10` `kube-dns`) times out, inspect the `kube-proxy` DaemonSet (`kubectl get ds,pods -n kube-system -l k8s-app=kube-proxy` and `kubectl logs -n kube-system -l k8s-app=kube-proxy`). A crashing `kube-proxy` stops programming `iptables`/`IPVS` Service routing rules on that Node.

### 4. Layer 4: Distinguish `Connection Refused` vs. `Connection Timed Out`
When `curl` or `wget` fails between `ecommerce` and `cybercheck`:
- **`Connection refused` (instant failure):** No firewall is blocking you! The packet reached the destination, and either `EndpointSlices` is empty, `targetPort` is wrong, or the app process crashed/bound to `127.0.0.1` instead of `0.0.0.0`.
- **`Connection timed out` (hangs for 5–30 seconds):** A `NetworkPolicy` (either `Egress` on the source Pod or `Ingress` on the destination Pod) is silently dropping packets. Inspect `kubectl get networkpolicy -n order-system` and verify both sides' `podSelector`, `namespaceSelector`, and `ports`.

### 5. Layer 5: Missing/Broken CNI Plugin & Broken `Gateway`/`HTTPRoute`/`Ingress`
Two additional CKA networking failures sit below Pods (CNI) and above Services (North-South routing):
- **Broken or missing CNI plugin:** If new Pods stay stuck in `ContainerCreating` with `network plugin is not ready: cni config uninitialized`, or Pods on different Nodes cannot ping each other:
  1. Check CNI DaemonSet Pods (`kubectl get pods -A | grep -E "calico|cilium|flannel|weave"`).
  2. SSH to the affected Node and verify CNI configuration files exist in `/etc/cni/net.d/` and binaries exist in `/opt/cni/bin/`.
  3. Confirm the CNI Pod CIDR matches `kube-controller-manager`'s `--cluster-cidr`.
- **Broken `Gateway`, `HTTPRoute`, or `Ingress` (`404` / `502` / `503`):**
  - **`404 Not Found`:** Check `kubectl describe httproute <name> -n order-system` (or `kubectl describe ingress`). Look for mismatched `hostnames`, wrong `PathPrefix`, missing `ingressClassName`, or an unattached `parentRefs.sectionName` (`Accepted: False` in `HTTPRoute` status).
  - **`502 Bad Gateway` / `503 Service Unavailable`:** Check `ResolvedRefs` on the `HTTPRoute` (`backendRefs` pointing to a wrong Service name or port, or cross-namespace backend missing a `ReferenceGrant`) and verify the backend Service has non-empty `EndpointSlices` and a matching `targetPort`.

<div class="callout-interview">
<strong>Hire-Ready Interview Signal:</strong> If an interviewer asks <em>"We applied a zero-trust Egress NetworkPolicy to our payment service, and suddenly all outbound API calls fail with DNS resolution timeouts—why?"</em>, answer: Adding any <code>Egress</code> NetworkPolicy switches the Pod to default-deny for all outbound traffic, including CoreDNS queries. You must add an explicit <code>Egress</code> rule allowing <code>UDP</code> and <code>TCP</code> port <code>53</code> to Pods labeled <code>k8s-app: kube-dns</code> in the <code>kube-system</code> namespace.
</div>

---

## Section D: Multi-File Code Walkthrough & Connection Map

Let us inspect the **working** networking manifests in `labs/day-23/working/` for `order-system`, showing aligned `Service` selectors, exact `targetPort` mappings, and a `NetworkPolicy` that safely allows CoreDNS (`:53`) plus `customer-db` (`:5432`).

### File 1: `00-namespace-and-labels.yaml`
```yaml
apiVersion: v1
kind: Namespace
metadata:
  name: order-system                     # [LINK A] Shared workload namespace
  labels:
    kubernetes.io/metadata.name: order-system  # [LINK B] Used by NetPols
```

### File 2: `01-ecommerce-svc.yaml`
```yaml
apiVersion: v1
kind: Service
metadata:
  name: ecommerce                        # [LINK C] DNS: ecommerce.order-system
  namespace: order-system                # [LINK A]
spec:
  type: ClusterIP
  selector:
    app: ecommerce                       # [LINK D] Must match Pod label!
  ports:
    - name: http
      port: 80                           # Service front-door port
      targetPort: 8080                   # [LINK D] Matches ecommerce container
```

### File 3: `02-cybercheck-svc.yaml`
```yaml
apiVersion: v1
kind: Service
metadata:
  name: cybercheck                       # [LINK C] DNS: cybercheck.order-system
  namespace: order-system                # [LINK A]
spec:
  type: ClusterIP
  selector:
    app: cybercheck                      # [LINK D] Matches cybercheck Pod label
  ports:
    - name: http
      port: 80
      targetPort: 8081                   # [LINK D] Matches cybercheck container
```

### File 4: `03-cybercheck-netpol.yaml`
```yaml
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: cybercheck-egress-allow-dns
  namespace: order-system                # [LINK A]
spec:
  podSelector:
    matchLabels:
      app: cybercheck                    # [LINK D] Applies to cybercheck Pods
  policyTypes:
    - Egress
  egress:
    - to:
        - namespaceSelector:
            matchLabels:
              kubernetes.io/metadata.name: kube-system  # [LINK B] CoreDNS NS
          podSelector:
            matchLabels:
              k8s-app: kube-dns          # [LINK C] Allows CoreDNS Pods
      ports:
        - protocol: UDP
          port: 53                       # [LINK C] DNS lookup (UDP)
        - protocol: TCP
          port: 53                       # [LINK C] Large DNS fallback (TCP)
    - to:
        - podSelector:
            matchLabels:
              app: customer-db           # Allows cybercheck -> customer-db
      ports:
        - protocol: TCP
          port: 5432                     # Canonical PostgreSQL port
```

### The 4 File-Connection Chains Map

Trace these four links to verify how `Service` discovery, `EndpointSlices`, `targetPort`, and `NetworkPolicy` DNS rules connect across `order-system`:

```text
[00-namespace-and-labels.yaml]           [03-cybercheck-netpol.yaml]
  name: order-system      <==[LINK A]==>   metadata.namespace: order-system
  label: metadata.name    <==[LINK B]==>   namespaceSelector (kube-system)
                                             |
[01-ecommerce-svc.yaml]                      | [LINK C] CoreDNS :53 UDP/TCP
  name: ecommerce         <==[LINK C]========+  egress -> k8s-app: kube-dns :53
  selector.app: ecommerce <==[LINK D]==>   ecommerce Pods (containerPort: 8080)
  targetPort: 8080        <==[LINK D]==>     |
                                             | [LINK D]
[02-cybercheck-svc.yaml]                     |
  selector.app: cybercheck <==[LINK D]=======+  cybercheck Pods (port: 8081)
  targetPort: 8081         <==[LINK D]=======+
```

---

## Section E: "Review the AI's Code" Audit Challenge

An AI assistant generated `labs/day-23/ai-audit-broken/order-networking-ai.yaml` to wire `ecommerce`, `shipping`, and `cybercheck` networking in `order-system`. **Hunt for 3 production networking bugs before reading the Answer Key.**

```yaml
apiVersion: v1
kind: Service
metadata:
  name: shipping-svc
  namespace: order-system
spec:
  type: ClusterIP
  selector:
    app: shipping-service
  ports:
    - name: http
      port: 80
      targetPort: 8082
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
    - name: http
      port: 80
      targetPort: 80
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: cybercheck-lockdown
  namespace: order-system
spec:
  podSelector:
    matchLabels:
      app: cybercheck
  policyTypes:
    - Egress
  egress:
    - to:
        - podSelector:
            matchLabels:
              app: customer-db
      ports:
        - protocol: TCP
          port: 5432
```

### Audit Answer Key (3 Production Bugs Caught)

1. **Bug 1 — Empty `EndpointSlices` on `shipping-svc` (`selector` Typo):**
   - **Where:** `shipping-svc` uses `selector.app: shipping-service`, whereas the `shipping` Pods carry label `app: shipping`.
   - **Why it breaks production:** `kubectl get endpointslices -n order-system -l kubernetes.io/service-name=shipping-svc` shows no endpoints. Every call from `ecommerce` to `http://shipping-svc` fails immediately with `Connection refused`.
   - **How to fix it:** Change `selector.app` to `shipping` so it matches the Pod template labels.

2. **Bug 2 — `502 Bad Gateway` / `Connection Refused` on `ecommerce` (`targetPort` Mismatch):**
   - **Where:** `ecommerce` Service sets `targetPort: 80`, but the `ecommerce` container listens on `8080`.
   - **Why it breaks production:** `EndpointSlices` looks populated, so the Service appears healthy at first glance, but `kube-proxy` forwards traffic to port `80` inside the container where nothing is listening—causing `502 Bad Gateway` at the Ingress.
   - **How to fix it:** Set `targetPort: 8080` to match `ecommerce`'s `containerPort: 8080`.

3. **Bug 3 — `cybercheck` CoreDNS Blocked by Egress `NetworkPolicy` (Missing Port `53`):**
   - **Where:** `cybercheck-lockdown` enables `policyTypes: ["Egress"]` and only allows `customer-db:5432`.
   - **Why it breaks production:** `cybercheck` cannot reach CoreDNS in `kube-system` on port `53` (UDP/TCP), so resolving `customer-db.order-system.svc.cluster.local` hangs and times out.
   - **How to fix it:** Add an `egress` rule allowing `UDP` and `TCP` port `53` to `namespaceSelector: { matchLabels: { kubernetes.io/metadata.name: kube-system } }` and `podSelector: { matchLabels: { k8s-app: kube-dns } }`.

---

## Section F: CKA Exam Speed & Inspection Toolkit

When debugging broken Services, Ingress `502`s, or `NetworkPolicy` black holes on the CKA exam, run these commands in order.

### Fast Networking Triage Commands

| Goal | Command |
|---|---|
| Check Services and EndpointSlices together | `kubectl get svc,endpointslices -n order-system` |
| Inspect `EndpointSlice` ready state & target ports | `kubectl get endpointslices -n order-system -o wide` |
| Verify Pod labels vs. Service selector | `kubectl get pods -n order-system --show-labels` |
| Test DNS resolution inside `order-system` | `kubectl run dns-test -n order-system --rm -it --restart=Never --image=busybox:1.36 -- nslookup kubernetes.default` |
| Test HTTP connectivity & headers (spot `502` / timeout) | `kubectl run curl-test -n order-system --rm -it --restart=Never --image=curlimages/curl:8.7.1 -- curl -v --max-time 5 http://ecommerce.order-system` |
| Check CoreDNS Pods, ConfigMap, and logs in `kube-system` | `kubectl logs -n kube-system -l k8s-app=kube-dns --tail=30` |
| Inspect CNI config (on Node, when Pods hang in `ContainerCreating`) | `ls -la /etc/cni/net.d/` (on Node) && `kubectl get pods -n kube-system` |
| Check `Gateway`, `HTTPRoute`, or `Ingress` status (`404`/`502`/`503`) | `kubectl describe gateway,httproute,ingress -n order-system` |
| List all `NetworkPolicy` rules in `order-system` | `kubectl describe networkpolicy -n order-system` |

### Fast Imperative & Patch Shortcuts

```bash
alias k=kubectl

# 1. Quickly patch a Service selector without editing YAML
k patch svc shipping-svc -n order-system -p '{"spec":{"selector":{"app":"shipping"}}}'

# 2. Quickly fix a Service targetPort
k patch svc ecommerce -n order-system --type='json' \
  -p='[{"op":"replace","path":"/spec/ports/0/targetPort","value":8080}]'

# 3. Check kube-proxy logs if Services still do not route
k logs -n kube-system -l k8s-app=kube-proxy --tail=30
```

---

## Section G: End-of-Day CKA Practice Exam Questions (2 Tasks)

Practice fixing real Service, Endpoint, and `NetworkPolicy` failures inside `order-system` under exam time pressure.

### Task 1: Fix Empty Endpoints & `502` `targetPort` Mismatch (Target: 6 Minutes)
- **Namespace:** `order-system`
- **Setup:** Ensure `ecommerce` (`:8080`) and `shipping` (`:8082`) Deployments are running, then apply `labs/day-23/ai-audit-broken/order-networking-ai.yaml`.
- **Requirements:**
  1. Diagnose why `shipping-svc` has empty `EndpointSlices` and fix the `shipping-svc` selector so its `EndpointSlices` populate with the `shipping` Pod IP.
  2. Diagnose why `ecommerce` returns `Connection refused` / `502` and update its `targetPort` to `8080`.
  3. Verify `kubectl get endpointslices -n order-system` shows valid `<PodIP>:8080` for `ecommerce` and `<PodIP>:8082` for `shipping-svc`.

### Task 2: Unblock CoreDNS (`:53`) on `cybercheck` Without Dropping Security (Target: 7 Minutes)
- **Namespace:** `order-system`
- **Requirements:**
  1. Confirm that `cybercheck-lockdown` blocks DNS queries from `app=cybercheck` Pods.
  2. Update `cybercheck-lockdown` so `cybercheck` Pods **keep** their `customer-db:5432` restriction **and** are allowed to query CoreDNS (`k8s-app: kube-dns` in `kube-system`) over both `UDP` and `TCP` port `53`.
  3. Verify DNS lookup succeeds from a Pod labeled `app=cybercheck` and save the `nslookup` output to `/tmp/cybercheck-dns.txt`.

---

### Solution & Verification

<div class="callout-solution">
<strong>Task 1 Solution & Verification:</strong>

```bash
# 1. Inspect empty EndpointSlices and mismatched targetPort
kubectl get svc,endpointslices -n order-system

# 2. Fix shipping-svc selector (shipping-service -> shipping)
kubectl patch svc shipping-svc -n order-system \
  -p '{"spec":{"selector":{"app":"shipping"}}}'

# 3. Fix ecommerce Service targetPort (80 -> 8080)
kubectl patch svc ecommerce -n order-system --type='json' \
  -p='[{"op":"replace","path":"/spec/ports/0/targetPort","value":8080}]'

# 4. Verify EndpointSlices now show Pod IPs on 8080 and 8082
kubectl get endpointslices -n order-system
```
</div>

<div class="callout-solution">
<strong>Task 2 Solution & Verification:</strong>

```bash
# 1. Apply the fixed NetworkPolicy allowing CoreDNS (:53 UDP/TCP) + customer-db (:5432)
kubectl apply -f labs/day-23/working/00-namespace-and-labels.yaml
kubectl apply -f - <<'EOF'
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: cybercheck-lockdown
  namespace: order-system
spec:
  podSelector:
    matchLabels:
      app: cybercheck
  policyTypes:
    - Egress
  egress:
    - to:
        - namespaceSelector:
            matchLabels:
              kubernetes.io/metadata.name: kube-system
          podSelector:
            matchLabels:
              k8s-app: kube-dns
      ports:
        - protocol: UDP
          port: 53
        - protocol: TCP
          port: 53
    - to:
        - podSelector:
            matchLabels:
              app: customer-db
      ports:
        - protocol: TCP
          port: 5432
EOF

# 2. Verify DNS resolution from a Pod with label app=cybercheck
kubectl run dns-verify -n order-system --labels="app=cybercheck" \
  --rm -i --restart=Never --image=busybox:1.36 -- \
  nslookup customer-db.order-system.svc.cluster.local > /tmp/cybercheck-dns.txt
cat /tmp/cybercheck-dns.txt
```
</div>
