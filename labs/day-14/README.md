# Day 14 Companion Labs — Week 2 Networking & Storage Troubleshooting

These manifests match **Day 14 (Sections D & E)** in the handbook.

## 1. Working Manifests (`working/`)
Apply the clean Week 2 reference manifests in `order-system`:

```bash
kubectl create ns order-system
kubectl apply -f working/
kubectl get sc fast-ssd
kubectl get pvc,svc,httproute,netpol -n order-system
```

## 2. AI-Audit Challenge (`ai-audit-broken/`)
Inspect `ai-audit-broken/week2-broken-stack.yaml` **before** applying it, or apply it to a test cluster to practice the 4-layer Week 2 triage:

```bash
kubectl apply -f ai-audit-broken/week2-broken-stack.yaml
kubectl describe pvc pg-data -n order-system
kubectl describe svc ecommerce-svc -n order-system
kubectl describe netpol shipping-egress -n order-system
```

Notice the 3 bugs:
1. `pg-data` PVC requests `storageClassName: fast-nvme` instead of `fast-ssd`.
2. `ecommerce-svc` sets `targetPort: 80` instead of `8080`.
3. `shipping-egress` omits CoreDNS (`UDP/TCP :53`) egress to `kube-system`.
