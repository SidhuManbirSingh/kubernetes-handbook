# Chapter 0: Welcome, Master Glossary & 30-Day Tracker

## How to Use This Handbook in the AI Era

In the AI-coding era, anyone can ask an AI assistant to spit out 200 lines of Kubernetes YAML in three seconds. That is no longer the hard part of the job.

The hard part is **reading** what the AI generated, **tracing** how five separate YAML files connect to each other, **catching** subtle bugs before they break production, and **debugging** a live cluster when something goes wrong at 2:00 AM.

That is why this handbook uses the <mark class="attn-highlight">**70 / 30 Rule**</mark>:

- **70% Reading, Tracing, Auditing & Debugging:** You will trace the **4 File-Connection Chains** (`[1] Traffic`, `[2] Config/Secret`, `[3] Storage`, and `[4] Identity`), spot hidden bugs in AI-generated pull requests, and inspect live clusters. Always <mark class="attn-highlight">validate all 4 chains independently—never trust AI YAML just because `kubectl apply` succeeds</mark>.
- **30% Fast Imperative CLI:** For the **Certified Kubernetes Administrator (CKA)** exam, typing YAML from scratch is too slow. You will master fast `kubectl` commands to generate, patch, and verify resources in seconds.

Every single chapter connects back to one real-world project: the **Online Order System** running inside a namespace called `order-system`. Companion runnable and broken YAML files live in the `labs/` folder alongside this book.

### Quick-Jump Index

- **Part I — Visual Learning Atlas:** [Chart 1: Roadmap](#atlas-chart-01) | [Chart 2: Architecture](#atlas-chart-02) | [Chart 3: Order System](#atlas-chart-03) | [Chart 4: 4 Chains](#atlas-chart-04) | [Chart 5: Workloads](#atlas-chart-05) | [Chart 6: Networking](#atlas-chart-06) | [Chart 7: Storage & Security](#atlas-chart-07) | [Chart 8: Troubleshooting](#atlas-chart-08)
- **Part II — Foundations & Chapters:** [Top 25 Glossary](#chapter-00-glossary-tracker-the-master-plain-english-keyword-glossary-top-25-terms) | [30-Day Progress Tracker](#chapter-00-glossary-tracker-30-day-cka-progress-tracker) | [Day 1: Cluster Architecture](#day-01-cluster-architecture)

---

## The Master Plain-English Keyword Glossary (Top 25 Terms)

Before we dive into Day 1, keep this plain-English cheat sheet handy. You already know basic Linux and Docker containers—here is how Kubernetes builds on top of them.

| # | Term | Plain-English Meaning | Everyday Analogy | Role in Online Order System |
|---|---|---|---|---|
| 1 | **Cluster** | A group of machines (servers) working together as one giant computer. | A fleet of delivery trucks managed by one dispatch office. | Runs the entire Online Order System 24/7. |
| 2 | **Control Plane** | The brain of the cluster that makes decisions and stores state. | The restaurant head chef and order-ticket board. | Decides where `ecommerce` and DB Pods run. |
| 3 | **Worker Node** | A server (VM or physical machine) that actually runs your containers. | A kitchen station with stoves and cooks. | Hosts the running `ecommerce`, `cybercheck`, and DB Pods. |
| 4 | **Container** | A packaged app with its own code and libraries (like Docker). | A sealed meal-prep box with everything needed inside. | Runs the `ecommerce` API or PostgreSQL process. |
| 5 | **Pod** | The smallest unit in Kubernetes; wraps one or more tightly coupled containers. | A delivery box holding 1 main dish (plus optional sauce cup). | One running instance of `ecommerce` or `customer-db`. |
| 6 | **Namespace** | A virtual folder inside a cluster that separates teams or apps. | Separate rooms inside one office building. | `order-system` isolates our 7 components (6 in Week 1 + Gateway/Ingress in Week 2). |
| 7 | **Deployment** | A manager that keeps stateless Pods running and handles rolling updates. | A shift manager ensuring 3 cashiers are always at the counter. | Runs `ecommerce`, `cybercheck`, and `shipping`. |
| 8 | **ReplicaSet** | The helper created by a Deployment to keep an exact count of identical Pods. | A headcount checker making sure 3 cashiers stay clocked in. | Replaces a crashed `ecommerce` Pod automatically. |
| 9 | **StatefulSet** | A manager for apps that need fixed names and dedicated disks. | Assigned numbered lockers (Locker 0, Locker 1) that never swap. | Runs `customer-db` (`D1`) and `inventory-db` (`D2`). |
| 10 | **DaemonSet** | Ensures exactly one copy of a Pod runs on every Worker Node. | A smoke detector installed in every single kitchen room. | Runs log collectors or node monitoring on every server. |
| 11 | **Service** | A stable virtual IP and DNS name in front of changing Pods. | A store's main phone number that forwards to whoever is on shift. | `ecommerce-svc` routes orders to healthy `ecommerce` Pods. |
| 12 | **EndpointSlice** | The live list of healthy Pod IPs currently behind a Service. | The live roster of cashiers actually standing at registers right now. | Holds the exact IPs of Ready `ecommerce` Pods. |
| 13 | **Ingress** | A classic rulebook for routing external HTTP/HTTPS URLs into Services. | A mall directory sign pointing shoppers to the right store. | Routes `orders.example.com` to `ecommerce-svc`. |
| 14 | **Gateway API** | The modern, role-split replacement for Ingress (`Gateway` + `HTTPRoute`). | Building security desk (`Gateway`) + floor map (`HTTPRoute`). | Routes external customer orders to `ecommerce-svc`. |
| 15 | **ConfigMap** | Stores non-secret settings (like URLs or log levels) as key-value pairs. | A public whiteboard on the wall with store hours. | Gives `ecommerce` the `DB_HOST` and `LOG_LEVEL`. |
| 16 | **Secret** | Stores sensitive data (passwords, API keys, TLS certs) separately. | A locked cash drawer only authorized staff can open. | Holds `cybercheck` Credit Card API key (`cc-api-creds`). |
| 17 | **PV & PVC** | `PV` is the actual storage disk; `PVC` is a Pod's request for a disk. | `PV` = physical warehouse shelf; `PVC` = your rental ticket for it. | Gives `customer-db` and `inventory-db` permanent disk space. |
| 18 | **StorageClass** | A template that auto-creates storage disks on demand. | A menu of disk tiers ("Fast SSD" vs "Standard HDD"). | Provisions `fast-ssd` disks automatically for our DBs. |
| 19 | **NetworkPolicy** | Firewall rules controlling which Pods can talk to which Pods or IPs. | Badge-access doors between kitchen, vault, and loading dock. | Lets `cybercheck` call the external Credit Card API on `:443`. |
| 20 | **ServiceAccount** | An identity badge worn by a Pod when it talks to the Kubernetes API. | An employee ID badge scanned at internal doors. | Gives `cybercheck` its own identity (`cybercheck-sa`). |
| 21 | **RBAC (Role & Binding)** | Permission rules (`Role`) attached to a user or ServiceAccount (`RoleBinding`). | Job permissions ("Cashier can open register, not the safe"). | Ensures `cybercheck-sa` can read only its own Secrets. |
| 22 | **kubelet** | The agent running on every Worker Node that starts and watches Pods. | The station supervisor following orders from the Head Chef. | Starts `ecommerce` containers via `containerd` and runs probes. |
| 23 | **etcd** | The cluster's database storing every object and desired state. | The master ledger book where every order and rule is written. | Remembers that `ecommerce` wants 3 replicas. |
| 24 | **CRD & Operator** | `CRD` adds a new object type; `Operator` is a custom robot managing it. | Teaching the kitchen a new recipe (`CRD`) + hiring a specialist (`Operator`). | Manages TLS certificates (`cert-manager`) or Postgres clusters. |
| 25 | **Reconciliation Loop** | The endless *Observe -> Compare -> Fix* cycle that self-heals the cluster. | A thermostat checking room temp and turning AC on/off forever. | Keeps `ecommerce` at 3 Pods even if a server reboots. |

---

## 30-Day CKA Progress Tracker

Check off each day as you complete all 7 sections (A through G) and the companion `labs/` exercises.

### Week 1: Foundations, File Wiring & Core Workloads

| Day | Topic | CKA Exam Domain (Weight) | Done | Notes / Weak Areas |
|---|---|---|---|---|
| **Day 1** | Cluster Architecture (Control Plane, Nodes, CRI/CNI/CSI, Reconcile Loop) | Cluster Architecture (25%) | &#9744; | |
| **Day 2** | Reading K8s Codebases & Tracing the 4 File Connection Chains | Architecture (25%) / Troubleshooting (30%) | &#9744; | |
| **Day 3** | Pods, Multi-Container Patterns (Init, Native Sidecars) & Lifecycles | Workloads & Scheduling (15%) | &#9744; | |
| **Day 4** | Deployments, ReplicaSets, Rolling Updates, Rollbacks & Probes | Workloads & Scheduling (15%) | &#9744; | |
| **Day 5** | StatefulSets, DaemonSets, Jobs & CronJobs (Building D1 & D2) | Workloads (15%) / Storage (10%) | &#9744; | |
| **Day 6** | ConfigMaps, Secrets & Preventing Credential Leaks | Workloads (15%) / Architecture (25%) | &#9744; | |
| **Day 7** | **Week 1 Review & Capstone Lab** (Wiring the Core Online Order System) | Mixed Lab | &#9744; | |

### Week 2: Storage, Scheduling & Networking

| Day | Topic | CKA Exam Domain (Weight) | Done | Notes / Weak Areas |
|---|---|---|---|---|
| **Day 8** | Storage Chains (PV, PVC, StorageClass, Dynamic Prov., Expansion) | Storage (10%) | &#9744; | |
| **Day 9** | Resource Management (Requests, Limits, QoS, OOMKilled, Quota, PDB) | Workloads & Scheduling (15%) | &#9744; | |
| **Day 10** | Pod Scheduling (nodeSelector, Affinity, Taints, Static Pods, HPA/VPA) | Workloads & Scheduling (15%) | &#9744; | |
| **Day 11** | Service Discovery (ClusterIP, NodePort, LB, Headless, EndpointSlices, DNS) | Services & Networking (20%) | &#9744; | |
| **Day 12** | North-South Traffic (Ingress, TLS/cert-manager, Gateway API) | Services & Networking (20%) | &#9744; | |
| **Day 13** | Zero-Trust Networking (NetworkPolicies: Default-Deny & Locking Arrows) | Services & Networking (20%) | &#9744; | |
| **Day 14** | **Week 2 Networking & Storage Troubleshooting Lab** | Troubleshooting (30%) | &#9744; | |

### Week 3: Security, Packaging & Cluster Administration

| Day | Topic | CKA Exam Domain (Weight) | Done | Notes / Weak Areas |
|---|---|---|---|---|
| **Day 15** | RBAC Security Chain (ServiceAccounts, Roles, Bindings, CSRs, `auth can-i`) | Cluster Architecture (25%) | &#9744; | |
| **Day 16** | Container Hardening (`securityContext`, Non-Root, PSS, Admission) | Cluster Architecture (25%) | &#9744; | |
| **Day 17** | Helm & Kustomize (Reading Templates vs. Auditing Rendered Output) | Cluster Architecture (25%) | &#9744; | |
| **Day 18** | CRDs, Operators & GitOps Fundamentals | Cluster Architecture (25%) | &#9744; | |
| **Day 19** | Cluster Lifecycle with `kubeadm` (Upgrades, `cordon` & `drain`) | Cluster Architecture (25%) | &#9744; | |
| **Day 20** | `etcd` Internals, Snapshot Backups & Disaster Recovery Restores | Cluster Architecture (25%) | &#9744; | |
| **Day 21** | **Week 3 Security & Cluster Admin Practice Lab** | Mixed Lab | &#9744; | |

### Week 4: Troubleshooting Mastery & CKA Exam Readiness

| Day | Topic | CKA Exam Domain (Weight) | Done | Notes / Weak Areas |
|---|---|---|---|---|
| **Day 22** | Workload Troubleshooting Playbook (Pending, ImagePull, CrashLoop, OOM) | Troubleshooting (30%) | &#9744; | |
| **Day 23** | Networking Troubleshooting Playbook (CoreDNS, Endpoints, NetPol, 502s) | Troubleshooting (30%) | &#9744; | |
| **Day 24** | Control Plane & Node Troubleshooting (kubelet, Static Pods, Certs) | Troubleshooting (30%) | &#9744; | |
| **Day 25** | Cluster Observability & Debugging (Metrics Server, Events, Logs) | Troubleshooting (30%) | &#9744; | |
| **Day 26** | CKA Exam Speed & Strategy (CLI tricks, `explain`, `jsonpath`, docs) | Exam Strategy | &#9744; | |
| **Day 27** | **Full-Length CKA Mock Exam #1** (17 Timed Scenarios + Walkthrough) | Full Mock | &#9744; | |
| **Day 28** | AI-Generated PR Audit Marathon & Weak-Area Drilling | Audit & Debug | &#9744; | |
| **Day 29** | **Full-Length CKA Mock Exam #2** (Hard Mode + Walkthrough) | Full Mock | &#9744; | |
| **Day 30** | Final Exam-Day Cheatsheet, Command Reference & Mental Checklist | Final Review | &#9744; | |
