# Day 12: North-South Traffic — Ingress, TLS/cert-manager, and Gateway API

**CKA Exam Domain:** Services & Networking (20%)  
**Online Order System Focus:** Routing External Customer HTTPS traffic (`:443`) for `orders.example.com` through `GatewayClass` (`order-gw-class`) -> `Gateway` (`order-gateway` with TLS Secret `order-tls-cert`) -> `HTTPRoute` (`order-httproute`) or `Ingress` (`order-ingress`) into `ecommerce-svc` (`:80` -> `8080`).

---

## Section A: Before You Read — Plain-English Keywords

Before we trace a single external HTTPS packet into `order-system`, let us define every new networking term in plain English.

| Keyword | Plain-English Meaning |
|---|---|
| **North-South Traffic** | Network traffic entering or leaving your Kubernetes cluster from the outside world (for example, a customer's browser hitting `orders.example.com`). |
| **East-West Traffic** | Network traffic moving strictly inside the cluster between your own services (for example, `ecommerce` calling `cybercheck` or `shipping`). |
| **Ingress** | The classic Kubernetes API object (`networking.k8s.io/v1`) that defines HTTP/HTTPS routing rules from outside the cluster to internal Services. |
| **IngressClass** | A cluster-wide label that tells Kubernetes which Ingress Controller (such as NGINX, Traefik, or HAProxy) should read and enforce a given `Ingress`. |
| **Ingress Controller** | The actual reverse-proxy Pods running in your cluster that watch `Ingress` objects and route real HTTP/HTTPS traffic. |
| **TLS Termination** | Decrypting incoming HTTPS traffic at the edge (the Gateway or Ingress) using a public certificate and private key, then forwarding plain HTTP inside the cluster. |
| **TLS Secret** | A Kubernetes Secret of type `kubernetes.io/tls` holding two keys: `tls.crt` (the public certificate) and `tls.key` (the private key). |
| **cert-manager** | A popular Kubernetes add-on that automatically requests, stores, and renews TLS certificates (such as `order-tls-cert`) from Let's Encrypt or an internal CA. |
| **Gateway API** | The modern, role-oriented successor to `Ingress` (`gateway.networking.k8s.io/v1`), now tested on the CKA exam alongside classic `Ingress`. |
| **GatewayClass** | The cluster-scoped blueprint in Gateway API that names the controller software (like `order-gw-class`) managing your gateways. |
| **Gateway** | The namespace-scoped entry point (`order-gateway`) that opens ports (`443`), binds hostnames (`orders.example.com`), and attaches TLS Secrets (`order-tls-cert`). |
| **HTTPRoute** | The routing rulebook (`order-httproute`) that attaches to a `Gateway` via `parentRefs` and sends matching URL paths to a `Service` via `backendRefs`. |

---

## Section B: The Big Picture & Everyday Analogy

Over the past few days, we wired **East-West** traffic inside the cluster using `ClusterIP` Services and CoreDNS. That works great when `shipping` talks to `customer-db`, because both Pods live inside the same cluster network.

However, an **External Customer** sitting at home on a laptop cannot reach a `ClusterIP` address directly. You could expose `ecommerce-svc` as a `NodePort` or `LoadBalancer`, but imagine running 20 microservices and paying for 20 separate cloud LoadBalancers, each with its own IP address and SSL certificate!

Instead, Kubernetes uses a single smart front door for **North-South** traffic. Think of a **modern shopping mall**:

1. **The Mall Developer (`GatewayClass`):** Decides which security and escalator company builds the mall entrances (`order-gw-class`). Platform engineers set this up once for the whole cluster.
2. **The Mall Main Entrance (`Gateway`):** Opens Door `#443` for HTTPS, puts up the sign `orders.example.com`, and checks every visitor's encrypted badge using the mall's security certificate (`order-tls-cert`). Cluster operators own this piece.
3. **The Storefront Directory (`HTTPRoute`):** Tells the entrance guard: *"Anyone asking for `orders.example.com/` goes straight to `ecommerce-svc` on port `80`."* App developers own this piece without needing permission to touch TLS certificates or ports.

In older clusters, a single **`Ingress`** object (`order-ingress`) combined the entrance, the TLS certificate, and the store directory into one file. Both **`Ingress`** and **Gateway API** (`GatewayClass` -> `Gateway` -> `HTTPRoute`) are heavily relevant for modern Kubernetes teams and the CKA exam, so we will master both in this chapter.

---

## Section C: Deep-Dive Textbook Walkthrough

Let us trace what happens when an External Customer types `https://orders.example.com` into their browser and hits our `order-system` namespace.

### 1. Classic Ingress (`networking.k8s.io/v1`) vs. Gateway API
For years, Kubernetes used `Ingress` as its standard HTTP router. Every classic `Ingress` rule specifies an `ingressClassName` (such as `nginx`), optional `tls` Secrets, and one or more paths with a `pathType`:
- **`Prefix`:** Matches URL path prefixes split by `/` (for example, `/orders` matches `/orders` and `/orders/42`, but not `/orders-v2`).
- **`Exact`:** Matches the URL path strictly character-for-character (`/orders` matches only `/orders`).
- **`ImplementationSpecific`:** Leaves path matching semantics up to the chosen Ingress Controller.

An `Ingress` object looks simple, but it has one big weakness: the standard `Ingress` spec only supports basic host and path routing.

Whenever teams needed traffic splitting (canary releases), header matching, or gRPC routing, they had to paste dozens of vendor-specific `annotations:` (like `nginx.ingress.kubernetes.io/rewrite-target`) into the `Ingress` YAML. That made manifests hard to port between controllers.

**Gateway API** solves this by splitting one overloaded `Ingress` into three clean, portable resources:

1. **`GatewayClass` (`order-gw-class`):** Cluster-scoped. Points to the controller (for example, `gateway.envoyproxy.io/gatewayclass-controller` or `io.cilium/gateway-controller`).
2. **`Gateway` (`order-gateway`):** Lives in `order-system`. Declares the `HTTPS` listener on port `443`, sets `hostname: orders.example.com`, and references the TLS Secret `order-tls-cert`.
3. **`HTTPRoute` (`order-httproute`):** Lives in `order-system`. Attaches to `order-gateway` using `parentRefs`, matches `orders.example.com` requests, and forwards them to `ecommerce-svc` on port `80`.

### 2. How TLS Termination & `cert-manager` Work
Customers expect the padlock icon (`HTTPS` on port `443`). When a browser connects to `orders.example.com:443`, the Gateway (or Ingress Controller) presents the public certificate stored in Secret **`order-tls-cert`**.

Inside Kubernetes, a TLS Secret must have `type: kubernetes.io/tls` and contain two base64-encoded data fields:
- `tls.crt`: The public X.509 certificate chain.
- `tls.key`: The matching private key.

In production, nobody renews certificates by hand every 90 days. Teams install **`cert-manager`**, which watches either:
- An `Ingress` annotation (`cert-manager.io/cluster-issuer: letsencrypt-prod`), or
- A `Gateway` annotation (`cert-manager.io/cluster-issuer: letsencrypt-prod`), or
- A dedicated `Certificate` custom resource naming `secretName: order-tls-cert`.

When `cert-manager` sees the request, it completes an ACME challenge (HTTP-01 or DNS-01) with Let's Encrypt, writes the signed `tls.crt` and `tls.key` into `order-tls-cert`, and automatically renews it before expiration. Once the Gateway decrypts the HTTPS packet (TLS Termination), it forwards plain HTTP traffic inside the cluster to `ecommerce-svc:80`, which `kube-proxy` routes to `ecommerce` Pods on `containerPort: 8080`.

### 3. The Four Critical Wiring Links in Gateway API
Every Gateway API failure in production or on the CKA exam comes down to one of four broken links:

- **Link 1 (`Gateway` -> `GatewayClass`):** `Gateway.spec.gatewayClassName` must match `GatewayClass.metadata.name` (`order-gw-class`). If it does not, the Gateway stays `Accepted: False` and never gets an IP address.
- **Link 2 (`Gateway` -> `TLS Secret`):** `Gateway.spec.listeners[0].tls.certificateRefs[0].name` must match an existing `kubernetes.io/tls` Secret (`order-tls-cert`) in the same namespace. If missing, `ResolvedRefs` turns `False`.
- **Link 3 (`HTTPRoute` -> `Gateway`):** `HTTPRoute.spec.parentRefs[0].name` must match `order-gateway`, and if `sectionName` is set (such as `https`), it must match the listener's `name` on the Gateway. Also, the Gateway's `allowedRoutes` must permit routes from that namespace, and <mark class="attn-highlight">cross-namespace backendRefs or certificateRefs require a ReferenceGrant</mark> (`gateway.networking.k8s.io/v1beta1`) in the target namespace.
- **Link 4 (`HTTPRoute` -> `Service` -> `Pod`):** `HTTPRoute.spec.rules[0].backendRefs[0]` must name `ecommerce-svc` and use <mark class="attn-highlight">the Service port (80), NOT the Pod containerPort (8080)</mark>. `ecommerce-svc` then maps `port: 80` to `targetPort: 8080`.

### 4. Canary Traffic Splitting (`weight`) & Header Matching in `HTTPRoute`
One of the biggest reasons the CKA exam tests Gateway API is native Layer 7 routing without controller-specific annotations. Inside `HTTPRoute.spec.rules`, you can match HTTP **headers** (or query params/methods) and split traffic across multiple Services using **`weight`**:

```yaml
rules:
  - matches:
      - headers:
          - name: X-Canary
            value: "true"
    backendRefs:
      - name: ecommerce-v2-svc   # Internal testers with X-Canary: true -> v2
        port: 80
  - matches:
      - path:
          type: PathPrefix
          value: /
    backendRefs:
      - name: ecommerce-svc      # 90% of customer traffic -> stable v1
        port: 80
        weight: 90
      - name: ecommerce-v2-svc   # 10% of customer traffic -> canary v2
        port: 80
        weight: 10
```

Gateway API computes each backend's share as `weight / sum(weights)`—so `90` and `10` send 90% to `ecommerce-svc` and 10% to `ecommerce-v2-svc` (omitting `weight` defaults to `1`).

### 5. Migrating an Existing `Ingress` to Gateway API (CKA Exam Playbook)
A very common 2025/2026 CKA exam task gives you a working `Ingress` (like `order-ingress`) and asks you to migrate it cleanly to Gateway API (`Gateway` + `HTTPRoute`) while reusing the existing TLS Secret and backend Service. Use this direct field-translation map:

| Classic `Ingress` Field | Gateway API Equivalent |
|---|---|
| `spec.ingressClassName: nginx` | `Gateway.spec.gatewayClassName: <existing-gatewayclass>` |
| `spec.tls[].hosts` + `secretName` | `Gateway.spec.listeners[].hostname` + `tls.certificateRefs` |
| `spec.rules[].host` | `HTTPRoute.spec.hostnames` |
| `pathType: Prefix` / `Exact` | `HTTPRoute` `matches[].path.type: PathPrefix` / `Exact` |
| `backend.service.name` & `port.number` | `HTTPRoute` `rules[].backendRefs[].name` & `port` |
| Vendor `annotations` (canary/headers) | Native `HTTPRoute` `matches.headers`, `filters`, and `weight` |

**5-Step Zero-Downtime Migration Checklist:**
1. **Inspect the source `Ingress` and cluster `GatewayClass`:** Run `kubectl get ingress order-ingress -n order-system -o yaml` and `kubectl get gatewayclass` (always reuse the cluster's existing `GatewayClass` name on the exam!).
2. **Create or verify the `Gateway`:** Bind the HTTPS listener on port `443` with `tls.mode: Terminate` pointing to the existing `order-tls-cert` Secret.
3. **Create the `HTTPRoute`:** Attach to the `Gateway` via `parentRefs`, copy `hostnames` and paths (`PathPrefix` / `Exact`), and point `backendRefs` to the same Service (`ecommerce-svc:80`).
4. **Verify status & test live:** Confirm `Accepted: True`, `Programmed: True`, and `ResolvedRefs: True` on both objects, and test via `curl -vk --resolve orders.example.com:443:<GW_IP> https://orders.example.com`.
5. **Cut over DNS & retire the `Ingress`:** Only delete `order-ingress` after traffic flows cleanly through `order-gateway`.

<div class="callout-interview">
<strong>Hire-Ready Interview Signal:</strong> If an interviewer asks <em>"Why is the industry moving from Ingress to Gateway API, and how do you debug a 404 or unprogrammed Gateway?"</em>, explain that Gateway API separates cluster-operator concerns (<code>GatewayClass</code> and <code>Gateway</code> TLS/ports) from developer routing rules (<code>HTTPRoute</code>) without vendor-specific annotations.

To debug, inspect <code>status.conditions</code> on both the <code>Gateway</code> (checking <code>Accepted</code> and <code>Programmed</code>) and the <code>HTTPRoute</code> (checking <code>Accepted</code> and <code>ResolvedRefs</code>).
</div>

---

## Section D: Multi-File Code Walkthrough & Connection Map

Let us inspect the five clean YAML files in `labs/day-12/working/` that wire North-South traffic for `orders.example.com` into `ecommerce-svc` (`:80` -> `8080`).

### File 1: `00-namespace.yaml`
```yaml
apiVersion: v1
kind: Namespace
metadata:
  name: order-system          # All Online Order System workloads live here
  labels:
    project: online-orders    # Used for route & policy selection
```

### File 2: `01-gatewayclass.yaml`
```yaml
apiVersion: gateway.networking.k8s.io/v1
kind: GatewayClass
metadata:
  name: order-gw-class        # [LINK 1] Referenced by Gateway.spec.gatewayClassName
spec:
  controllerName: example.net/order-gateway-controller
  description: GatewayClass for Online Order System North-South traffic
```

### File 3: `02-gateway.yaml`
```yaml
apiVersion: gateway.networking.k8s.io/v1
kind: Gateway
metadata:
  name: order-gateway         # [LINK 3] Referenced by HTTPRoute.spec.parentRefs
  namespace: order-system
  annotations:
    cert-manager.io/cluster-issuer: letsencrypt-prod
spec:
  gatewayClassName: order-gw-class   # [LINK 1] Must match GatewayClass name
  listeners:
    - name: https                    # [LINK 3] Optional sectionName target
      protocol: HTTPS
      port: 443
      hostname: orders.example.com
      tls:
        mode: Terminate              # Decrypt HTTPS here at the Gateway
        certificateRefs:
          - kind: Secret
            name: order-tls-cert     # [LINK 2] Must exist in order-system
      allowedRoutes:
        namespaces:
          from: Same                 # Only routes in order-system may attach
```

### File 4: `03-httproute.yaml`
```yaml
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: order-httproute
  namespace: order-system
spec:
  parentRefs:
    - name: order-gateway            # [LINK 3] Attaches to order-gateway
      sectionName: https             # Matches listener[0].name
  hostnames:
    - "orders.example.com"
  rules:
    - matches:
        - path:
            type: PathPrefix
            value: /
      backendRefs:
        - name: ecommerce-svc        # [LINK 4] Must match Service metadata.name
          port: 80                   # [LINK 4] Service port (NOT Pod 8080!)
```

### File 5: `04-ingress-legacy.yaml` (Classic Ingress Equivalent)
```yaml
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: order-ingress
  namespace: order-system
  annotations:
    cert-manager.io/cluster-issuer: letsencrypt-prod
spec:
  ingressClassName: nginx            # Selects the NGINX Ingress Controller
  tls:
    - hosts:
        - orders.example.com
      secretName: order-tls-cert     # Reuses the same TLS Secret
  rules:
    - host: orders.example.com
      http:
        paths:
          - path: /
            pathType: Prefix
            backend:
              service:
                name: ecommerce-svc  # Sends traffic to ecommerce-svc:80
                port:
                  number: 80         # Service port, which forwards to 8080
```

### The 4 File-Connection Chains Map

Trace each arrow from the External Customer all the way to the `ecommerce` container on port `8080` using our 4 File-Connection Chains:

```text
[1] Traffic (Gateway -> HTTPRoute -> Service -> Pod):
  External Customer --(HTTPS :443, orders.example.com)--> [02-gateway.yaml]
    parentRefs: order-gateway (https) <==[LINK 3]== [03-httproute.yaml]
    backendRefs: ecommerce-svc :80    ===[LINK 4]==> [ecommerce-svc] :80->8080
                                                       ==> [Pod: ecommerce]

[2] Config/Secret (TLS Certificate):
  [02-gateway.yaml] tls.certificateRefs ==[LINK 2]==> [Secret: order-tls-cert]

[3] Storage (Cluster-Scoped Controller Blueprint):
  (N/A for volumes here; GatewayClass order-gw-class is cluster-scoped [LINK 1])

[4] Identity (Namespace & GatewayClass Ownership):
  [02-gateway.yaml] gatewayClassName: order-gw-class ==[LINK 1]==> [01-gatewayclass.yaml]
  [00-namespace.yaml] order-system -> allowedRoutes.namespaces.from: Same
```

---

## Section E: "Review the AI's Code" Audit Challenge

An AI coding assistant generated `labs/day-12/ai-audit-broken/gateway-ai-pr.yaml` to expose `orders.example.com` via Gateway API. **Read every line carefully and find the 3 subtle production bugs before checking the Answer Key.**

```yaml
apiVersion: gateway.networking.k8s.io/v1
kind: GatewayClass
metadata:
  name: order-gw-class
spec:
  controllerName: example.net/order-gateway-controller
---
apiVersion: gateway.networking.k8s.io/v1
kind: Gateway
metadata:
  name: order-gateway
  namespace: order-system
spec:
  gatewayClassName: order-gateway-class
  listeners:
    - name: https
      protocol: HTTPS
      port: 443
      hostname: orders.example.com
      tls:
        mode: Terminate
        certificateRefs:
          - kind: Secret
            name: tls-secret
      allowedRoutes:
        namespaces:
          from: Same
---
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: order-httproute
  namespace: order-system
spec:
  parentRefs:
    - name: order-gateway
      sectionName: https
  hostnames:
    - "orders.example.com"
  rules:
    - matches:
        - path:
            type: PathPrefix
            value: /
      backendRefs:
        - name: ecommerce-svc
          port: 8080
```

### Audit Answer Key (3 Production Bugs Caught)

1. **Bug 1 — Wrong `gatewayClassName` (`order-gateway-class` vs `order-gw-class`):**
   - **Where:** `Gateway.spec.gatewayClassName` is set to `order-gateway-class`, but the `GatewayClass` created at the top of the file is named `order-gw-class`.
   - **Why it breaks production:** Kubernetes accepts the YAML without any syntax error, but no controller claims `order-gateway`. The Gateway never receives an external IP and stays stuck with `Programmed: Unknown` or `Accepted: False`.
   - **How to catch it fast:** Run `kubectl describe gateway order-gateway -n order-system` and check `Status.Conditions` or compare `spec.gatewayClassName` against `kubectl get gatewayclass`.

2. **Bug 2 — Missing/Wrong TLS Secret Name (`tls-secret` vs `order-tls-cert`):**
   - **Where:** `Gateway.spec.listeners[0].tls.certificateRefs[0].name` points to `tls-secret` instead of our canonical TLS Secret `order-tls-cert`.
   - **Why it breaks production:** The HTTPS listener cannot load the certificate for `orders.example.com`, so TLS handshakes fail for every customer.
   - **How to catch it fast:** Run `kubectl describe gateway order-gateway -n order-system` and look for `ResolvedRefs: False` with reason `InvalidCertificateRef`.

3. **Bug 3 — `HTTPRoute` Targets Pod Port `8080` Instead of Service Port `80`:**
   - **Where:** `HTTPRoute.spec.rules[0].backendRefs[0].port` is `8080`, even though `ecommerce-svc` exposes `port: 80` (`targetPort: 8080`).
   - **Why it breaks production:** `HTTPRoute` `backendRefs` always talk to the **Service** port (`80`), not the container's internal `targetPort` (`8080`). Because `ecommerce-svc` has no port `8080`, the Gateway returns `500` or `503` errors.
   - **How to catch it fast:** Run `kubectl get svc ecommerce-svc -n order-system` to verify the Service's `PORT(S)` column (`80/TCP`) and check `HTTPRoute` `ResolvedRefs` status.

---

## Section F: CKA Exam Speed & Inspection Toolkit

Use these fast commands to inspect, create, and verify Ingress and Gateway API resources on the CKA exam.

### North-South Inspection & Testing Commands

| Goal | Command |
|---|---|
| List GatewayClasses, Gateways & HTTPRoutes | `kubectl get gatewayclass,gateway,httproute -n order-system` |
| Check Gateway IP, listeners & `Programmed` status | `kubectl describe gateway order-gateway -n order-system` |
| Check HTTPRoute `Accepted` & `ResolvedRefs` status | `kubectl describe httproute order-httproute -n order-system` |
| List Ingresses and assigned addresses | `kubectl get ingress -n order-system` |
| Inspect TLS Secret (`tls.crt` / `tls.key`) | `kubectl describe secret order-tls-cert -n order-system` |
| View Ingress/Gateway Controller logs | `kubectl logs -n ingress-nginx -l app.kubernetes.io/component=controller` |
| Test HTTPS routing locally without editing `/etc/hosts` | `curl -vk --resolve orders.example.com:443:<GW_IP> https://orders.example.com` |

### Fast Imperative CLI Shortcuts (Ingress & TLS Secret)

```bash
# 1. Create a TLS Secret quickly from existing cert/key files
kubectl create secret tls order-tls-cert -n order-system --cert=tls.crt --key=tls.key

# 2. Generate a classic Ingress manifest in 2 seconds (--dry-run=client -o yaml)
# Note: trailing "/*" sets pathType: Prefix; omitting "*" sets pathType: Exact!
kubectl create ingress order-ingress -n order-system \
  --class=nginx \
  --rule="orders.example.com/*=ecommerce-svc:80,tls=order-tls-cert" \
  --dry-run=client -o yaml > 04-ingress-legacy.yaml

# 3. Note: Gateway, GatewayClass, and HTTPRoute do not have kubectl create subcommands.
# Copy a clean template or use kubectl explain gateway.spec --recursive during the exam!
```

---

## Section G: End-of-Day CKA Practice Exam Questions (2 Tasks)

Complete both tasks in `order-system` before checking the solutions below.

### Task 1: Expose `ecommerce-svc` via Classic Ingress with TLS (Target: 7 Minutes)
- **Namespace:** `order-system`
- **Requirements:**
  1. Create a self-signed TLS certificate for `orders.example.com` (using `openssl`) and store it in a Kubernetes TLS Secret named `order-tls-cert` inside `order-system`.
  2. Create an `Ingress` named `order-ingress` in `order-system` using `ingressClassName: nginx`.
  3. Route `https://orders.example.com/` (`pathType: Prefix`) to `ecommerce-svc` on port `80`, terminating TLS with `order-tls-cert`.

### Task 2: Migrate `order-ingress` to Gateway API (Target: 9 Minutes)
- **Namespace:** `order-system`
- **Requirements:**
  1. Create a `GatewayClass` named `order-gw-class` with `controllerName: example.net/order-gateway-controller`.
  2. Create a `Gateway` named `order-gateway` in `order-system` using `order-gw-class`, listening on `HTTPS` port `443` for `orders.example.com`, terminating TLS with `order-tls-cert`, and allowing routes from the `Same` namespace.
  3. Create an `HTTPRoute` named `order-httproute` in `order-system` attached to `order-gateway` (`sectionName: https`) for hostname `orders.example.com`, forwarding `/` (`PathPrefix`) to `ecommerce-svc` port `80`.

---

### Solution & Verification

<div class="callout-solution">
<strong>Task 1 Solution & Verification:</strong>

```bash
# 1. Generate a self-signed cert & create the TLS Secret
openssl req -x509 -nodes -days 365 -newkey rsa:2048 \
  -keyout /tmp/tls.key -out /tmp/tls.crt -subj "/CN=orders.example.com"
kubectl create secret tls order-tls-cert -n order-system \
  --cert=/tmp/tls.crt --key=/tmp/tls.key

# 2. Create the Ingress imperatively
kubectl create ingress order-ingress -n order-system \
  --class=nginx \
  --rule="orders.example.com/*=ecommerce-svc:80,tls=order-tls-cert"

# 3. Verify Secret and Ingress
kubectl get secret order-tls-cert -n order-system
kubectl describe ingress order-ingress -n order-system
```
</div>

<div class="callout-solution">
<strong>Task 2 Solution & Verification:</strong>

> **Prerequisite:** Your cluster must have Gateway API CRDs (`gateway.networking.k8s.io`) and a Gateway controller (such as Envoy Gateway, Cilium, or NGINX Gateway Fabric) installed for `Gateway` and `HTTPRoute` to be accepted and programmed.

```bash
# Apply the Gateway API manifests (or create from YAML)
kubectl apply -f - <<EOF
apiVersion: gateway.networking.k8s.io/v1
kind: GatewayClass
metadata:
  name: order-gw-class
spec:
  controllerName: example.net/order-gateway-controller
---
apiVersion: gateway.networking.k8s.io/v1
kind: Gateway
metadata:
  name: order-gateway
  namespace: order-system
spec:
  gatewayClassName: order-gw-class
  listeners:
    - name: https
      protocol: HTTPS
      port: 443
      hostname: orders.example.com
      tls:
        mode: Terminate
        certificateRefs:
          - kind: Secret
            name: order-tls-cert
      allowedRoutes:
        namespaces:
          from: Same
---
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: order-httproute
  namespace: order-system
spec:
  parentRefs:
    - name: order-gateway
      sectionName: https
  hostnames:
    - "orders.example.com"
  rules:
    - matches:
        - path:
            type: PathPrefix
            value: /
      backendRefs:
        - name: ecommerce-svc
          port: 80
EOF

# Verify all 3 Gateway API objects and their status conditions
kubectl get gatewayclass,gateway,httproute -n order-system
kubectl describe httproute order-httproute -n order-system
```
</div>
