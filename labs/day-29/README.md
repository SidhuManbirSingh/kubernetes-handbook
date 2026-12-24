# Day 29 Companion Labs — CKA Mock Exam #2 (Hard Mode)

These manifests match **Day 29 (Sections D & E)** in the handbook.

## 1. Working Manifests (`working/`)
Apply the `order-gateway`, 90/10 canary `order-httproute`, `default-deny-all`, and `allow-order-flows` NetworkPolicies:

```bash
kubectl create ns order-system --dry-run=client -o yaml | kubectl apply -f -
kubectl apply -f working/02-order-default-deny-netpol.yaml
kubectl apply -f working/03-order-allow-flows-netpol.yaml
kubectl apply --dry-run=client -f working/00-order-gateway.yaml
kubectl apply --dry-run=client -f working/01-order-httproute.yaml
```

## 2. AI-Audit Challenge (`ai-audit-broken/`)
Inspect `ai-audit-broken/hard-mode-ai-pr.yaml` for 3 subtle bugs:
1. `HTTPRoute` `sectionName: http-listener` does not match `Gateway` listener `http`.
2. `backendRefs` port `80` mismatches `ecommerce-svc` port `8080`.
3. `NetworkPolicy` omits DNS UDP/TCP `53` egress under `default-deny-all`.
