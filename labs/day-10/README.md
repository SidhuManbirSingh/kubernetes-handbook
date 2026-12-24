# Day 10 Companion Labs — Pod Scheduling, Taints & HPA

These manifests match **Day 10 (Sections D & E)** in the handbook.

## 1. Working Manifests (`working/`)
Apply the `order-system` namespace, `ecommerce` Deployment with `podAntiAffinity`, `ecommerce-hpa`, and `customer-db` with `tolerations` + `nodeAffinity`:

```bash
kubectl apply -f working/
kubectl get deploy,sts,hpa,pods -n order-system -o wide
```

Note: `customer-db-0` requires a node labeled `disk=ssd` (for example, `kubectl label node <node> disk=ssd`).

## 2. AI-Audit Challenge (`ai-audit-broken/`)
Inspect `ai-audit-broken/scheduling-ai-pr.yaml` **before** applying it to spot the 3 subtle production bugs:
1. `ecommerce-hpa` targets `ecommerce-api` instead of `ecommerce`, and `ecommerce` lacks `requests.cpu`.
2. `ecommerce` uses hard `requiredDuringSchedulingIgnoredDuringExecution` `podAntiAffinity` with `replicas: 4`.
3. `customer-db` tolerates `workload=db` instead of `workload=database`, and omits `nodeAffinity`.
