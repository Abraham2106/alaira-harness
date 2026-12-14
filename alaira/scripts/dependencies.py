"""Report internal manifest edges and strongly connected components from pnpm."""
import json
import subprocess
from pathlib import Path


def reachable(edges, start):
    seen = set()
    pending = [start]
    while pending:
        node = pending.pop()
        if node not in seen:
            seen.add(node)
            pending.extend(edges[node] - seen)
    return seen


def summarize(packages, fields):
    edges = {
        name: {dep for field in fields for dep in pkg.get(field, {}) if dep in packages}
        for name, pkg in packages.items()
    }
    closure = {name: reachable(edges, name) for name in edges}
    cycles = []
    visited = set()
    for name in sorted(edges):
        if name in visited:
            continue
        group = sorted(dep for dep in closure[name] if name in closure[dep])
        visited.update(group)
        if len(group) > 1 or name in edges[name]:
            cycles.append(group)
    return {
        "edges": sum(map(len, edges.values())),
        "cycles": cycles,
        "withoutInbound": sorted(set(edges).difference(*edges.values())),
        "dependencies": {name: sorted(edges[name]) for name in sorted(edges)},
    }


if __name__ == "__main__":
    rows = json.loads(subprocess.check_output(["pnpm", "-r", "list", "--depth", "-1", "--json"]))
    packages = {row["name"]: json.loads((Path(row["path"]) / "package.json").read_text(encoding="utf8"))
                for row in rows}
    if len(packages) != len(rows):
        raise ValueError("Duplicate workspace names")
    fields = []
    report = {"packages": len(packages)}
    for label, extra in (("direct", ["dependencies", "optionalDependencies"]),
                         ("withPeers", ["peerDependencies"]), ("withDev", ["devDependencies"])):
        fields.extend(extra)
        report[label] = summarize(packages, fields)
    print(json.dumps(report, indent=2))
