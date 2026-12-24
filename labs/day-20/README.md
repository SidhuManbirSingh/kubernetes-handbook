# Day 20 Companion Labs — etcd Internals, Snapshot Backups & Restore

These manifests match **Day 20 (Sections D & E)** in the handbook.

## 1. Working Manifests (`working/`)
- `etcd-static-pod-reference.yaml`: Reference Static Pod manifest (do **not** apply with `kubectl apply`—this file represents `/etc/kubernetes/manifests/etcd.yaml` managed by `kubelet` on a `kubeadm` control-plane node).
- `order-system-state-marker.yaml`: Apply before taking a practice `etcd` snapshot to verify state survives disaster recovery:

```bash
kubectl create ns order-system --dry-run=client -o yaml | kubectl apply -f -
kubectl apply -f working/order-system-state-marker.yaml
kubectl get configmap order-backup-marker -n order-system
```

## 2. AI-Audit Challenge (`ai-audit-broken/`)
Inspect `ai-audit-broken/etcd-restore-ai.yaml` **before** using it as a Static Pod manifest. Spot the three bugs:
1. `metadata.namespace` set to `default` instead of `kube-system`.
2. `--data-dir=/var/lib/etcd-restored` does not match `volumeMounts[0].mountPath: /var/lib/etcd` (writes go to ephemeral container disk!).
3. `volumes[0].hostPath.path` still points to `/var/lib/etcd` instead of `/var/lib/etcd-restored`.
