# Day 5 Companion Labs — StatefulSets, DaemonSets, Jobs & CronJobs

These manifests match **Day 5 (Sections D & E)** in the handbook.

## 1. Working Manifests (`working/`)
Apply `fast-ssd`, `customer-db`, `inventory-db`, and `nightly-stock-audit`:

```bash
kubectl apply -f working/
kubectl get sc,secret,svc,sts,pvc,cronjob -n order-system
```

*Note:* `00-fast-ssd-sc.yaml` uses `kubernetes.io/no-provisioner` as a portable placeholder. On `kind` or `minikube`, you may point `storageClassName` to your cluster's default dynamic provisioner (such as `standard` or `rancher.io/local-path`) if you want PVCs to bind automatically.

## 2. AI-Audit Challenge (`ai-audit-broken/`)
Inspect `ai-audit-broken/db-and-audit-ai-pr.yaml` for 3 bugs:
1. `customer-db-headless` Service forgot `clusterIP: None`.
2. `customer-db` StatefulSet `serviceName: customer-db-svc` does not match `customer-db-headless`.
3. `nightly-stock-audit` CronJob sets `restartPolicy: Always` (rejected by API server).
