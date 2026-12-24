# Day 24 Companion Labs — Control Plane & Node Troubleshooting

These manifests match **Day 24 (Sections D & E)** in the handbook.

> **Note:** `00-kubelet-config.yaml`, `01-kube-apiserver-static.yaml`, and `02-kube-scheduler-static.yaml` are host-level reference manifests (`/var/lib/kubelet/config.yaml` and `/etc/kubernetes/manifests/*.yaml`). Do **not** run `kubectl apply` on host-level `KubeletConfiguration` or Control Plane Static Pods—inspect them on the node or use `03-order-system-canary.yaml` to verify scheduling in `order-system`.

## 1. Working Manifests (`working/`)
Verify `order-system` scheduling after fixing Control Plane components:

```bash
kubectl create ns order-system --dry-run=client -o yaml | kubectl apply -f -
kubectl apply -f working/03-order-system-canary.yaml
kubectl get pod shipping-health-check -n order-system -o wide
```

## 2. AI-Audit Challenge (`ai-audit-broken/`)
Review `ai-audit-broken/control-plane-ai.yaml` and spot the 3 bugs:
1. `KubeletConfiguration.cgroupDriver: cgroupfs` mismatches `containerd`'s `systemd` cgroup driver, crashing `kubelet`.
2. `KubeletConfiguration.staticPodPath: /etc/kubernetes/static-pods-typo` breaks Static Pod discovery.
3. `kube-scheduler` uses `--kubeconfig=/etc/kubernetes/scheduler.conf-missing`, crashing the scheduler and leaving `order-system` Pods `Pending`.
