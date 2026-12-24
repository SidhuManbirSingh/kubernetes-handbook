# Day 2 Companion Labs — Reading K8s Codebases & Tracing the 4 Chains

These manifests match **Day 2 (Sections D & E)** in the handbook.

## 1. Working Manifests (`working/`)
Apply the complete `ecommerce` chain (`Namespace`, `ServiceAccount`, `ConfigMap`, `Deployment`, `Service`):

```bash
kubectl apply -f working/
kubectl get sa,cm,deploy,pods,svc,endpointslices -n order-system
```

## 2. AI-Audit Challenge (`ai-audit-broken/`)
Inspect `ai-audit-broken/order-service-ai-pr.yaml` before applying, or apply it to watch all three connection-chain bugs fail live:

```bash
kubectl apply -f working/00-namespace.yaml
kubectl apply -f ai-audit-broken/order-service-ai-pr.yaml
kubectl describe rs -n order-system
```

Look for:
1. `serviceAccountName: ecommerce-service-account` mismatch (Chain 1).
2. `configMapRef.name: ecommerce-cfg` typo causing `CreateContainerConfigError` (Chain 3).
3. `targetPort: 80` instead of `8080` (Chain 2).
