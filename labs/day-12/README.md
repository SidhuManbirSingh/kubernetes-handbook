# Day 12 Companion Labs — North-South Traffic (Ingress, TLS & Gateway API)

These manifests match **Day 12 (Sections D & E)** in the handbook.

## 1. Working Manifests (`working/`)
Ensure the Gateway API CRDs are installed on your test cluster, then create a test TLS secret and apply the working manifests:

```bash
openssl req -x509 -nodes -days 365 -newkey rsa:2048 \
  -keyout /tmp/tls.key -out /tmp/tls.crt -subj "/CN=orders.example.com"
kubectl create ns order-system
kubectl create secret tls order-tls-cert -n order-system \
  --cert=/tmp/tls.crt --key=/tmp/tls.key

kubectl apply -f working/
kubectl get gatewayclass,gateway,httproute,ingress -n order-system
```

## 2. AI-Audit Challenge (`ai-audit-broken/`)
Inspect `ai-audit-broken/gateway-ai-pr.yaml` **before** applying it, or apply it to a test cluster to observe how `order-gateway` and `order-httproute` fail silently:

```bash
kubectl apply -f ai-audit-broken/gateway-ai-pr.yaml
kubectl describe gateway order-gateway -n order-system
kubectl describe httproute order-httproute -n order-system
```

Notice the 3 bugs:
1. `Gateway.spec.gatewayClassName` says `order-gateway-class` instead of `order-gw-class`.
2. `Gateway` `tls.certificateRefs` points to `tls-secret` instead of `order-tls-cert`.
3. `HTTPRoute` `backendRefs` sends traffic to port `8080` instead of Service port `80`.
