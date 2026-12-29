#!/usr/bin/env python3
"""Read literal workspace module names from bounded XML sent as JSON on stdin."""

from __future__ import annotations

import json
import re
import sys
from typing import TypedDict
from xml.parsers import expat

MAX_XML_BYTES = 1024 * 1024
MAX_REQUEST_BYTES = 4 * 1024 * 1024
MAX_DEPTH = 64
MAX_MODULES = 256
MAX_NODES = 50_000
NAMESPACE_SEPARATOR = "\x1f"
ELEMENT_NAME = re.compile(r"^[A-Za-z_][A-Za-z0-9_.-]*$")


class WorkspaceXmlError(ValueError):
    """The workspace XML is outside the supported literal subset."""


class ElementFrame(TypedDict):
    path_matches: bool
    is_module: bool
    has_child: bool
    has_text: bool
    text: list[str]


def _parse_request() -> tuple[str, list[str]]:
    raw = sys.stdin.buffer.readline(MAX_REQUEST_BYTES + 1)
    if len(raw) > MAX_REQUEST_BYTES:
        raise WorkspaceXmlError("workspace XML request exceeds the size limit")
    try:
        request = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise WorkspaceXmlError("expected a UTF-8 JSON request") from exc
    if not isinstance(request, dict) or set(request) != {"text", "elementPath"}:
        raise WorkspaceXmlError("expected text and elementPath fields")

    text = request["text"]
    element_path = request["elementPath"]
    if not isinstance(text, str):
        raise WorkspaceXmlError("text must be a string")
    if (
        not isinstance(element_path, list)
        or not element_path
        or len(element_path) > MAX_DEPTH
        or any(not isinstance(name, str) or not ELEMENT_NAME.fullmatch(name) for name in element_path)
    ):
        raise WorkspaceXmlError("elementPath must contain simple XML element names")
    try:
        size = len(text.encode("utf-8"))
    except UnicodeEncodeError as exc:
        raise WorkspaceXmlError("text must be valid Unicode") from exc
    if size > MAX_XML_BYTES:
        raise WorkspaceXmlError("workspace XML exceeds the size limit")
    return text, element_path


def parse_workspace_xml(text: str, element_path: list[str]) -> list[str]:
    parser = expat.ParserCreate(namespace_separator=NAMESPACE_SEPARATOR)
    parser.buffer_text = True
    stack: list[ElementFrame] = []
    modules: list[str] = []
    node_count = 0
    root_namespace = ""

    def split_name(name: str) -> tuple[str, str]:
        if NAMESPACE_SEPARATOR in name:
            namespace, _, local_name = name.partition(NAMESPACE_SEPARATOR)
            return namespace, local_name
        return "", name

    def reject_doctype(*_args: object) -> None:
        raise WorkspaceXmlError("DTD declarations are not supported")

    def reject_entity(*_args: object) -> None:
        raise WorkspaceXmlError("entity declarations are not supported")

    def reject_external_entity(*_args: object) -> int:
        raise WorkspaceXmlError("external entities are not supported")

    def reject_entity_reference(value: str) -> None:
        if value.startswith("&") and value.endswith(";"):
            raise WorkspaceXmlError("entity references are not supported")

    def start_element(name: str, _attributes: dict[str, str]) -> None:
        nonlocal node_count, root_namespace
        node_count += 1
        if node_count > MAX_NODES:
            raise WorkspaceXmlError("workspace XML contains too many nodes")
        depth = len(stack) + 1
        if depth > MAX_DEPTH:
            raise WorkspaceXmlError("workspace XML exceeds the depth limit")

        namespace, local_name = split_name(name)
        if not stack:
            root_namespace = namespace
        elif stack[-1]["has_text"]:
            raise WorkspaceXmlError("mixed XML content is not supported")
        else:
            stack[-1]["has_child"] = True

        parent_matches = not stack or bool(stack[-1]["path_matches"])
        path_matches = (
            namespace == root_namespace
            and parent_matches
            and depth <= len(element_path)
            and local_name == element_path[depth - 1]
        )
        is_module = path_matches and depth == len(element_path)
        if is_module and len(modules) + sum(bool(frame["is_module"]) for frame in stack) >= MAX_MODULES:
            raise WorkspaceXmlError("workspace XML contains too many modules")
        stack.append(
            {
                "path_matches": path_matches,
                "is_module": is_module,
                "has_child": False,
                "has_text": False,
                "text": [],
            }
        )

    def character_data(value: str) -> None:
        if not stack or not value.strip():
            return
        frame = stack[-1]
        if frame["has_child"]:
            raise WorkspaceXmlError("mixed XML content is not supported")
        frame["has_text"] = True
        if frame["is_module"]:
            frame["text"].append(value)

    def end_element(_name: str) -> None:
        frame = stack.pop()
        if not frame["is_module"]:
            return
        value = "".join(frame["text"]).strip()
        if not value:
            raise WorkspaceXmlError("workspace module cannot be empty")
        if "&" in value:
            raise WorkspaceXmlError("workspace module entity references are not supported")
        if "${" in value:
            raise WorkspaceXmlError("workspace module property expansion is not supported")
        modules.append(value)

    parser.StartDoctypeDeclHandler = reject_doctype
    parser.EntityDeclHandler = reject_entity
    parser.ExternalEntityRefHandler = reject_external_entity
    parser.DefaultHandler = reject_entity_reference
    parser.StartElementHandler = start_element
    parser.CharacterDataHandler = character_data
    parser.EndElementHandler = end_element
    parser.SetParamEntityParsing(expat.XML_PARAM_ENTITY_PARSING_NEVER)
    try:
        parser.Parse(text.encode("utf-8"), True)
    except expat.ExpatError as exc:
        raise WorkspaceXmlError(f"invalid XML: {exc}") from exc
    return modules


def main() -> int:
    try:
        text, element_path = _parse_request()
        modules = parse_workspace_xml(text, element_path)
    except (WorkspaceXmlError, OSError, RecursionError) as exc:
        print(f"workspace-xml: {exc}", file=sys.stderr)
        return 1
    sys.stdout.write(json.dumps(modules, ensure_ascii=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
