from datetime import timedelta
from typing import Any, Optional

import networkx as nx
from sqlalchemy.orm import Session

from app.models import Account, Transaction


def build_transaction_graph(
    db: Session,
    min_amount: Optional[float] = None,
    start_date: Optional[Any] = None,
    end_date: Optional[Any] = None,
) -> tuple[nx.DiGraph, list[Transaction]]:
    q = db.query(Transaction)
    if min_amount is not None:
        q = q.filter(Transaction.amount >= min_amount)
    if start_date is not None:
        q = q.filter(Transaction.timestamp >= start_date)
    if end_date is not None:
        q = q.filter(Transaction.timestamp <= end_date)
    txs = q.order_by(Transaction.timestamp.asc()).all()

    g = nx.DiGraph()
    accounts_map = {a.account_number: a for a in db.query(Account).all()}

    for tx in txs:
        for acct in (tx.sender_account, tx.receiver_account):
            if acct not in g:
                acc_obj = accounts_map.get(acct)
                g.add_node(
                    acct,
                    holder_name=acc_obj.holder_name if acc_obj else f"Account {acct}",
                    account_type=acc_obj.account_type if acc_obj else "standard",
                    institution=acc_obj.institution if acc_obj else "Synthetic Bank",
                    risk_tier=acc_obj.risk_tier if acc_obj else "low",
                    risk_score=float(acc_obj.risk_score) if acc_obj else 0.0,
                    is_flagged=bool(acc_obj.is_flagged) if acc_obj else False,
                )
        if g.has_edge(tx.sender_account, tx.receiver_account):
            edge = g[tx.sender_account][tx.receiver_account]
            edge["total_amount"] += float(tx.amount)
            edge["tx_count"] += 1
            edge["tx_ids"].append(tx.transaction_id)
            edge["suspicious"] = edge["suspicious"] or bool(tx.is_suspicious)
            edge["max_anomaly"] = max(edge["max_anomaly"], float(tx.anomaly_score))
        else:
            g.add_edge(
                tx.sender_account,
                tx.receiver_account,
                total_amount=float(tx.amount),
                tx_count=1,
                tx_ids=[tx.transaction_id],
                suspicious=bool(tx.is_suspicious),
                max_anomaly=float(tx.anomaly_score),
                currency=tx.currency,
            )

    return g, txs


def detect_circular_patterns(g: nx.DiGraph, max_len: int = 6, limit: int = 20) -> list[list[str]]:
    cycles: list[list[str]] = []
    try:
        for cycle in nx.simple_cycles(g, length_bound=max_len):
            if len(cycle) >= 3:
                cycles.append(cycle)
                if len(cycles) >= limit:
                    break
    except Exception:
        # Fallback if graph too large or networkx version differs
        for cycle in nx.simple_cycles(g):
            if 3 <= len(cycle) <= max_len:
                cycles.append(cycle)
                if len(cycles) >= limit:
                    break
    return cycles


def get_account_network(
    db: Session,
    account_id: str,
    depth: int = 2,
    min_amount: Optional[float] = None,
) -> dict[str, Any]:
    g, txs = build_transaction_graph(db, min_amount=min_amount)
    if account_id not in g:
        return {
            "center_account": account_id,
            "found": False,
            "nodes": [],
            "edges": [],
            "stats": {
                "degree_centrality": 0.0,
                "in_degree": 0,
                "out_degree": 0,
                "total_incoming": 0.0,
                "total_outgoing": 0.0,
                "connected_components": nx.number_weakly_connected_components(g) if len(g) else 0,
                "cycles_involving_account": [],
            },
            "recent_transactions": [],
        }

    # BFS ego subgraph (undirected view for neighborhood discovery)
    und = g.to_undirected()
    sub_nodes = {account_id}
    frontier = {account_id}
    for _ in range(max(1, min(depth, 4))):
        nxt = set()
        for node in frontier:
            nxt.update(und.neighbors(node))
        frontier = nxt - sub_nodes
        sub_nodes.update(frontier)

    sub_g = g.subgraph(sub_nodes).copy()
    centrality = nx.degree_centrality(g) if len(g) > 1 else {account_id: 0.0}
    cycles = [c for c in detect_circular_patterns(sub_g, max_len=6) if account_id in c]
    cycle_nodes = {n for c in cycles for n in c}

    nodes_out = []
    for n, data in sub_g.nodes(data=True):
        in_deg = sub_g.in_degree(n)
        out_deg = sub_g.out_degree(n)
        nodes_out.append({
            "id": n,
            "label": n,
            "holder_name": data.get("holder_name", n),
            "account_type": data.get("account_type", "standard"),
            "institution": data.get("institution", "Synthetic Bank"),
            "risk_tier": data.get("risk_tier", "low"),
            "risk_score": data.get("risk_score", 0.0),
            "is_flagged": data.get("is_flagged", False),
            "is_center": n == account_id,
            "in_cycle": n in cycle_nodes,
            "degree_centrality": round(float(centrality.get(n, 0.0)), 4),
            "in_degree": in_deg,
            "out_degree": out_deg,
        })

    edges_out = []
    for u, v, data in sub_g.edges(data=True):
        in_cycle_edge = any(
            u in c and v in c and (c.index(v) == (c.index(u) + 1) % len(c))
            for c in cycles
        )
        edges_out.append({
            "id": f"{u}->{v}",
            "source": u,
            "target": v,
            "total_amount": round(float(data["total_amount"]), 2),
            "tx_count": int(data["tx_count"]),
            "tx_ids": data["tx_ids"],
            "suspicious": bool(data["suspicious"]) or in_cycle_edge,
            "in_cycle": in_cycle_edge,
            "max_anomaly": round(float(data["max_anomaly"]), 3),
            "currency": data.get("currency", "INR"),
        })

    incoming_sum = sum(float(d["total_amount"]) for _, _, d in g.in_edges(account_id, data=True))
    outgoing_sum = sum(float(d["total_amount"]) for _, _, d in g.out_edges(account_id, data=True))
    acct_txs = [
        {
            "transaction_id": tx.transaction_id,
            "timestamp": tx.timestamp.isoformat(),
            "sender_account": tx.sender_account,
            "receiver_account": tx.receiver_account,
            "amount": float(tx.amount),
            "currency": tx.currency,
            "transaction_type": tx.transaction_type,
            "is_suspicious": tx.is_suspicious,
            "anomaly_score": float(tx.anomaly_score),
        }
        for tx in txs
        if tx.sender_account == account_id or tx.receiver_account == account_id
    ][-40:]

    return {
        "center_account": account_id,
        "found": True,
        "nodes": nodes_out,
        "edges": edges_out,
        "stats": {
            "degree_centrality": round(float(centrality.get(account_id, 0.0)), 4),
            "in_degree": g.in_degree(account_id),
            "out_degree": g.out_degree(account_id),
            "total_incoming": round(incoming_sum, 2),
            "total_outgoing": round(outgoing_sum, 2),
            "connected_components": nx.number_weakly_connected_components(g),
            "subgraph_node_count": sub_g.number_of_nodes(),
            "subgraph_edge_count": sub_g.number_of_edges(),
            "cycles_involving_account": cycles,
        },
        "recent_transactions": acct_txs,
    }


def get_full_network_overview(db: Session, min_amount: Optional[float] = None) -> dict[str, Any]:
    g, _ = build_transaction_graph(db, min_amount=min_amount)
    if len(g) == 0:
        return {"nodes": [], "edges": [], "stats": {"total_nodes": 0, "total_edges": 0, "cycles": []}}

    centrality = nx.degree_centrality(g) if len(g) > 1 else {}
    cycles = detect_circular_patterns(g, max_len=6, limit=15)
    cycle_nodes = {n for c in cycles for n in c}

    nodes = [
        {
            "id": n,
            "label": n,
            "holder_name": data.get("holder_name", n),
            "account_type": data.get("account_type", "standard"),
            "risk_tier": data.get("risk_tier", "low"),
            "risk_score": data.get("risk_score", 0.0),
            "is_flagged": data.get("is_flagged", False),
            "in_cycle": n in cycle_nodes,
            "degree_centrality": round(float(centrality.get(n, 0.0)), 4),
            "in_degree": g.in_degree(n),
            "out_degree": g.out_degree(n),
        }
        for n, data in g.nodes(data=True)
    ]
    edges = [
        {
            "id": f"{u}->{v}",
            "source": u,
            "target": v,
            "total_amount": round(float(data["total_amount"]), 2),
            "tx_count": int(data["tx_count"]),
            "tx_ids": data["tx_ids"],
            "suspicious": bool(data["suspicious"]),
            "in_cycle": any(u in c and v in c and c.index(v) == (c.index(u) + 1) % len(c) for c in cycles),
            "currency": data.get("currency", "INR"),
        }
        for u, v, data in g.edges(data=True)
    ]
    return {
        "nodes": nodes,
        "edges": edges,
        "stats": {
            "total_nodes": g.number_of_nodes(),
            "total_edges": g.number_of_edges(),
            "connected_components": nx.number_weakly_connected_components(g),
            "density": round(nx.density(g), 4),
            "cycles": cycles,
        },
    }


def trace_funds_between_accounts(
    db: Session,
    source_account: str,
    target_account: Optional[str] = None,
    max_hops: int = 5,
    min_amount: Optional[float] = None,
) -> dict[str, Any]:
    g, _ = build_transaction_graph(db, min_amount=min_amount)
    if source_account not in g:
        return {"found": False, "message": f"Account '{source_account}' not found in transaction records.", "paths": [], "nodes": [], "edges": []}

    paths: list[list[str]] = []
    shortest_path: list[str] = []

    if target_account:
        if target_account not in g:
            return {"found": False, "message": f"Target account '{target_account}' not found in transaction records.", "paths": [], "nodes": [], "edges": []}
        try:
            shortest_path = nx.shortest_path(g, source=source_account, target=target_account)
            for p in nx.all_simple_paths(g, source=source_account, target=target_account, cutoff=max_hops):
                paths.append(p)
                if len(paths) >= 12:
                    break
        except nx.NetworkXNoPath:
            return {"found": False, "message": f"No directed transfer path found from {source_account} to {target_account}.", "paths": [], "nodes": [], "edges": []}
    else:
        # Trace forward reachable paths up to 3 hops from source_account
        reachable = nx.single_source_shortest_path(g, source_account, cutoff=min(max_hops, 3))
        paths = [p for p in reachable.values() if len(p) >= 2][:15]
        shortest_path = paths[0] if paths else [source_account]

    path_nodes = {n for p in paths for n in p} | {source_account}
    path_edges: set[tuple[str, str]] = set()
    for p in paths:
        for i in range(len(p) - 1):
            path_edges.add((p[i], p[i + 1]))

    path_details = []
    for p in paths:
        legs = []
        total_flow = 0.0
        for i in range(len(p) - 1):
            u, v = p[i], p[i + 1]
            e = g[u][v]
            total_flow += float(e["total_amount"])
            legs.append({
                "from": u,
                "to": v,
                "total_amount": round(float(e["total_amount"]), 2),
                "tx_count": int(e["tx_count"]),
                "tx_ids": e["tx_ids"],
            })
        path_details.append({"nodes": p, "hop_count": len(p) - 1, "cumulative_edge_amount": round(total_flow, 2), "legs": legs})

    nodes = [
        {"id": n, "label": n, **g.nodes[n], "is_source": n == source_account, "is_target": n == target_account}
        for n in path_nodes
    ]
    edges = [
        {
            "id": f"{u}->{v}",
            "source": u,
            "target": v,
            "total_amount": round(float(g[u][v]["total_amount"]), 2),
            "tx_count": int(g[u][v]["tx_count"]),
            "tx_ids": g[u][v]["tx_ids"],
            "suspicious": True,
        }
        for (u, v) in path_edges
    ]
    return {
        "found": bool(paths),
        "source_account": source_account,
        "target_account": target_account,
        "shortest_path": shortest_path,
        "paths": path_details,
        "nodes": nodes,
        "edges": edges,
    }
