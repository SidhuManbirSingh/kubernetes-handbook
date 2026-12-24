# Day 8 Companion Labs — Storage Chains (PV, PVC, StorageClass)

These manifests match **Day 8 (Sections D & E)** in the handbook.

## 1. Working Manifests (`working/`)
Apply the `order-system` namespace, `fast-ssd` StorageClass, and both database StatefulSets (`customer-db` and `inventory-db`):

```bash
kubectl apply -f working/
kubectl get sc fast-ssd
kubectl get sts,pvc,pv -n order-system
```

Note: In a local `kind` or `minikube` lab, update `provisioner: ebs.csi.aws.com` in `working/01-storageclass-fast-ssd.yaml` to match your cluster's provisioner from `kubectl get sc`.

## 2. AI-Audit Challenge (`ai-audit-broken/`)
Inspect `ai-audit-broken/storage-ai-pr.yaml` **before** applying it to catch the 3 subtle storage bugs:
1. `StorageClass` uses `reclaimPolicy: Delete` and `volumeBindingMode: Immediate`.
2. `volumeClaimTemplates` references `fast_ssd` (underscore) and `ReadWriteMany` (unsupported on block CSI).
3. `volumeMounts[0].name` (`pg-storage`) does not match `volumeClaimTemplates[0].metadata.name` (`pg-data`).
