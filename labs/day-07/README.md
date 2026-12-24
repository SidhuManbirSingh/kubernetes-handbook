# Day 7 Companion Labs — Week 1 Capstone (Online Order System)

These manifests match **Day 7 (Sections D & E)** in the handbook.

## 1. Working Manifests (`working/`)
Deploy the complete Week 1 `order-system` stack:

```bash
kubectl apply -f working/
kubectl get sa,cm,secret,deploy,sts,cronjob,svc,endpointslices -n order-system
```

*Note:* If your local cluster (`kind`, `minikube`, `k3s`) uses a default `StorageClass` other than `fast-ssd`, update `storageClassName` in `working/03-databases.yaml` so `customer-db-0` and `inventory-db-0` PVCs bind automatically.

## 2. AI-Audit Challenge (`ai-audit-broken/`)
Inspect `ai-audit-broken/order-system-broken-capstone.yaml` for 3 cross-component bugs:
1. `ecommerce-config` sets `DB_HOST: customer-db` instead of `customer-db-headless`.
2. `cybercheck-svc` sets `targetPort: 8080` instead of `8081`.
3. `shipping` Deployment uses `serviceAccountName: ecommerce-sa` instead of `shipping-sa`.
