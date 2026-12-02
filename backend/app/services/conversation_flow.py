"""Arbre de qualification data-driven : format BROUILLON (à revoir après les appels terrain).

Un arbre est un dict JSON (stockable en base ou en fichier) :

    {
      "version": 1,
      "start": "type_travaux",
      "nodes": {
        "type_travaux": {
          "type": "choice",
          "prompt": "Quels travaux souhaitez-vous ?",
          "options": [
            {"id": "int", "label": "Peinture intérieure", "next": "surface",
             "set": {"service_slug": "peinture-interieure"}, "tax_rate": "10"},
            {"id": "ext", "label": "Façade", "next": "surface",
             "set": {"service_slug": "ravalement"}}
          ]
        },
        "surface": {"type": "input", "prompt": "Surface en m² ?", "field": "surface_m2",
                    "kind": "number", "next": "cp"},
        "cp": {"type": "input", "prompt": "Code postal du chantier ?", "field": "postal_code",
               "kind": "postal_code", "next": "fin"},
        "fin": {"type": "end", "prompt": "Merci, votre devis est en préparation."}
      }
    }

Le moteur est pur (aucun accès DB ni LLM) : l'état sérialisable vit sur la
Conversation, le serveur valide chaque réponse contre le nœud COURANT (pas de
saut forgé par le client), et la fin de qualification est décidée ici.
`tax_rate` (pourcentage) se passe à `vat.applicable_tax_rate(tree_rate=...)`.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from decimal import Decimal, InvalidOperation
from typing import Any

SUPPORTED_VERSION = 1
NODE_TYPES = {"choice", "input", "end"}
INPUT_KINDS = {"text", "number", "postal_code"}
_POSTAL_RE = re.compile(r"^\d{5}$")
MAX_TEXT_LEN = 500


class FlowError(ValueError):
    """Réponse invalide pour le nœud courant (à renvoyer en 422)."""


class TreeError(ValueError):
    """Arbre mal formé (erreur de configuration, détectée au chargement)."""


@dataclass(frozen=True)
class Option:
    id: str
    label: str
    next: str
    set: dict[str, str] = field(default_factory=dict)
    tax_rate: Decimal | None = None


@dataclass(frozen=True)
class Node:
    id: str
    type: str
    prompt: str
    options: tuple[Option, ...] = ()
    field: str | None = None
    kind: str | None = None
    next: str | None = None


@dataclass(frozen=True)
class Tree:
    start: str
    nodes: dict[str, Node]


@dataclass(frozen=True)
class FlowState:
    node_id: str
    answers: dict[str, Any]
    tax_rate: Decimal | None = None
    # True une fois un nœud « end » atteint (node_id garde ce nœud pour son message).
    complete: bool = False
    # Message brut qui a fait avancer l'état jusqu'ici : sert à reconnaître un réessai
    # dont la réponse a été enregistrée mais jamais reçue par le client.
    last_input: str | None = None

    def to_json(self) -> dict[str, Any]:
        return {
            "node_id": self.node_id,
            "answers": dict(self.answers),
            "tax_rate": str(self.tax_rate) if self.tax_rate is not None else None,
            "complete": self.complete,
            "last_input": self.last_input,
        }

    @classmethod
    def from_json(cls, data: dict[str, Any]) -> FlowState:
        rate = data.get("tax_rate")
        return cls(
            node_id=data["node_id"],
            answers=dict(data.get("answers") or {}),
            tax_rate=Decimal(rate) if rate is not None else None,
            complete=bool(data.get("complete")),
            last_input=data.get("last_input"),
        )


def _decimal(value: Any, where: str) -> Decimal:
    try:
        return Decimal(str(value))
    except InvalidOperation as exc:
        raise TreeError(f"{where} : tax_rate invalide ({value!r})") from exc


def load_tree(raw: dict[str, Any]) -> Tree:
    """Valide et charge un arbre. Toute incohérence lève TreeError."""
    if raw.get("version") != SUPPORTED_VERSION:
        raise TreeError(f"version d'arbre non supportée : {raw.get('version')!r}")
    raw_nodes = raw.get("nodes")
    if not isinstance(raw_nodes, dict) or not raw_nodes:
        raise TreeError("l'arbre n'a aucun nœud")

    nodes: dict[str, Node] = {}
    for node_id, n in raw_nodes.items():
        ntype = n.get("type")
        if ntype not in NODE_TYPES:
            raise TreeError(f"{node_id} : type inconnu {ntype!r}")
        prompt = n.get("prompt") or ""
        if ntype == "choice":
            opts = n.get("options") or []
            if not opts:
                raise TreeError(f"{node_id} : choix sans option")
            options = tuple(
                Option(
                    id=o["id"],
                    label=o["label"],
                    next=o["next"],
                    set=dict(o.get("set") or {}),
                    tax_rate=_decimal(o["tax_rate"], f"{node_id}.{o['id']}")
                    if o.get("tax_rate") is not None
                    else None,
                )
                for o in opts
            )
            if len({o.id for o in options}) != len(options):
                raise TreeError(f"{node_id} : identifiants d'option en double")
            nodes[node_id] = Node(node_id, ntype, prompt, options=options)
        elif ntype == "input":
            kind = n.get("kind", "text")
            if kind not in INPUT_KINDS or not n.get("field") or not n.get("next"):
                raise TreeError(f"{node_id} : saisie mal définie")
            nodes[node_id] = Node(
                node_id, ntype, prompt, field=n["field"], kind=kind, next=n["next"]
            )
        else:
            nodes[node_id] = Node(node_id, ntype, prompt)

    start = raw.get("start")
    if start not in nodes:
        raise TreeError(f"nœud de départ inconnu : {start!r}")
    for node in nodes.values():
        targets = [o.next for o in node.options] + ([node.next] if node.next else [])
        for target in targets:
            if target not in nodes:
                raise TreeError(f"{node.id} : renvoie vers un nœud inconnu {target!r}")
    tree = Tree(start=start, nodes=nodes)
    _check_no_cycle(tree)
    return tree


def _check_no_cycle(tree: Tree) -> None:
    visiting: set[str] = set()
    done: set[str] = set()

    def visit(node_id: str) -> None:
        if node_id in done:
            return
        if node_id in visiting:
            raise TreeError(f"cycle détecté via {node_id!r}")
        visiting.add(node_id)
        node = tree.nodes[node_id]
        for target in [o.next for o in node.options] + ([node.next] if node.next else []):
            visit(target)
        visiting.discard(node_id)
        done.add(node_id)

    visit(tree.start)


def start(tree: Tree) -> FlowState:
    return _settle(tree, FlowState(node_id=tree.start, answers={}))


def current_node(tree: Tree, state: FlowState) -> Node:
    """Nœud à afficher (le nœud « end » une fois la qualification terminée)."""
    node = tree.nodes.get(state.node_id)
    if node is None:
        raise FlowError(f"nœud courant inconnu : {state.node_id!r}")
    return node


def match_option(node: Node, text: str) -> Option | None:
    """Option dont l'id ou le libellé correspond au texte (clic sur un bouton)."""
    wanted = (text or "").strip().casefold()
    return next(
        (o for o in node.options if wanted in (o.id.casefold(), o.label.casefold())), None
    )


def answer_choice(tree: Tree, state: FlowState, option_id: str) -> FlowState:
    node = _require(tree, state, "choice")
    option = next((o for o in node.options if o.id == option_id), None)
    if option is None:
        raise FlowError(f"option {option_id!r} invalide pour {node.id!r}")
    answers = {**state.answers, node.id: option.id, **option.set}
    rate = option.tax_rate if option.tax_rate is not None else state.tax_rate
    return _settle(tree, FlowState(node_id=option.next, answers=answers, tax_rate=rate))


def answer_input(tree: Tree, state: FlowState, value: str) -> FlowState:
    node = _require(tree, state, "input")
    assert node.field and node.next  # garanti par load_tree
    answers = {**state.answers, node.field: _parse(node, value)}
    return _settle(
        tree, FlowState(node_id=node.next, answers=answers, tax_rate=state.tax_rate)
    )


def _require(tree: Tree, state: FlowState, expected: str) -> Node:
    if state.complete:
        raise FlowError("qualification déjà terminée")
    node = tree.nodes.get(state.node_id)
    if node is None:
        raise FlowError(f"nœud courant inconnu : {state.node_id!r}")
    if node.type != expected:
        raise FlowError(f"{node.id!r} attend une réponse de type {node.type!r}")
    return node


def _parse(node: Node, value: str) -> Any:
    text = (value or "").strip()
    if not text:
        raise FlowError("réponse vide")
    if node.kind == "number":
        try:
            number = Decimal(text.replace(",", "."))
        except InvalidOperation as exc:
            raise FlowError("nombre attendu") from exc
        if not number.is_finite() or number <= 0:
            raise FlowError("nombre positif attendu")
        return str(number)
    if node.kind == "postal_code":
        if not _POSTAL_RE.match(text):
            raise FlowError("code postal à 5 chiffres attendu")
        return text
    if len(text) > MAX_TEXT_LEN:
        raise FlowError("réponse trop longue")
    return text


# Un nœud « end » termine la qualification.
def _settle(tree: Tree, state: FlowState) -> FlowState:
    if tree.nodes[state.node_id].type == "end":
        return FlowState(state.node_id, state.answers, state.tax_rate, complete=True)
    return state
