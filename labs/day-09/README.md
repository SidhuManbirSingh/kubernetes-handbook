# Day 9 Companion Labs — Resource Management, QoS & PDB

These manifests match **Day 9 (Sections D & E)** in the handbook.

## 1. Working Manifests (`working/`)
Apply the `order-system` namespace, `LimitRange`, `ResourceQuota`, `ecommerce` Deployment (`Burstable`), and `customer-db` StatefulSet (`Guaranteed`) + `customer-db-pdb`:

```bash
kubectl apply -f working/
kubectl describe resourcequota,limitrange -n order-system
kubectl get pods -n order-system -o custom-columns=NAME:.metadata.name,QOS:.status.qosClass
kubectl get pdb -n order-system
```

## 2. AI-Audit Challenge (`ai-audit-broken/`)
Inspect `ai-audit-broken/resources-ai-pr.yaml` **before** applying it to spot the 3 production bugs:
1. `ResourceQuota` is set without a `LimitRange`, while `cybercheck` omits `resources` (Pods rejected).
2. `customer-db-pdb` specifies both `minAvailable` and `maxUnavailable` (invalid API spec).
3. `customer-db-pdb` uses `app: customer-database` instead of `app: customer-db` (protects zero Pods).
