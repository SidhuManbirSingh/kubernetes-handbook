# Day 19 Companion Labs — Cluster Lifecycle, Cordon & Drain

These manifests match **Day 19 (Sections D & E)** in the handbook.

## 1. Working Manifests (`working/`)
Apply the namespace, `ecommerce` (`replicas: 3`) + `ecommerce-pdb` (`minAvailable: 2`), and `customer-db` (`replicas: 2`) + `customer-db-pdb` (`minAvailable: 1`):

```bash
kubectl create ns order-system --dry-run=client -o yaml | kubectl apply -f -
kubectl apply -f working/
kubectl get pdb -n order-system
kubectl drain <worker-node> --ignore-daemonsets --delete-emptydir-data
kubectl uncordon <worker-node>
```

## 2. AI-Audit Challenge (`ai-audit-broken/`)
Inspect `ai-audit-broken/order-pdb-ai.yaml` **before** applying it. Spot the three bugs:
1. Removed `apiVersion: policy/v1beta1` instead of `policy/v1`.
2. Both `minAvailable: 2` and `maxUnavailable: 1` set simultaneously (mutually exclusive, and `minAvailable: 2` blocks draining a 2-replica StatefulSet).
3. Wrong label selector `app: customer-database` instead of `app: customer-db`.
