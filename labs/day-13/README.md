# Day 13 Companion Labs — Zero-Trust Networking (NetworkPolicies)

These manifests match **Day 13 (Sections D & E)** in the handbook.

## 1. Working Manifests (`working/`)
Apply the Zero-Trust `NetworkPolicy` set to `order-system` (requires a policy-aware CNI such as Calico or Cilium):

```bash
kubectl apply -f working/
kubectl get netpol -n order-system
kubectl describe netpol cybercheck-egress -n order-system
```

## 2. AI-Audit Challenge (`ai-audit-broken/`)
Inspect `ai-audit-broken/netpol-ai-pr.yaml` **before** applying it, or apply it to a test cluster to see why `cybercheck` cannot resolve DNS or reach `customer-db`:

```bash
kubectl apply -f ai-audit-broken/netpol-ai-pr.yaml
kubectl describe netpol -n order-system
```

Notice the 3 bugs:
1. `cybercheck-egress` omits CoreDNS egress (`UDP/TCP :53` to `kube-system`), breaking DNS resolution.
2. `customer-db-ingress` targets `app: postgres` instead of `app: customer-db`, leaving `customer-db` isolated.
3. `cybercheck-egress` uses `ipBlock: 0.0.0.0/0` with no `except` block for private RFC 1918 CIDRs.
