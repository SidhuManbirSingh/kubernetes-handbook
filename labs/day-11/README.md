# Day 11 Companion Labs — Service Discovery, EndpointSlices & CoreDNS

These manifests match **Day 11 (Sections D & E)** in the handbook.

## 1. Working Manifests (`working/`)
Apply the `order-system` namespace and all four service chains (`cybercheck-svc`, `shipping-svc`, `ecommerce-svc` NodePort `:30080`, and `customer-db-headless`):

```bash
kubectl apply -f working/
kubectl get svc,endpointslices,pods -n order-system
```

## 2. AI-Audit Challenge (`ai-audit-broken/`)
Inspect `ai-audit-broken/services-ai-pr.yaml` **before** applying it to spot the 3 subtle production bugs:
1. `ecommerce-svc` sets `nodePort: 8080` (invalid: outside `30000-32767`).
2. `shipping-svc` uses `targetPort: 8080` instead of `8082`.
3. `customer-db-headless` selects `app: customer` instead of `app: customer-db`.
