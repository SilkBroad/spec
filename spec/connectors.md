# Connector protocol

A connector does the work behind an offer: a model, an API, a proxy, a machine. The node keeps everything else:
keys, listings, jobs, payments, signing, caps and limits. This document is the language-neutral interface between
the two, so a connector can be written in any language or run as a remote service. It is local to one seller and
never crosses the network between peers, so it does not change protocol version 1.

## Transports

| Transport | How the node starts it | Messages |
| --- | --- | --- |
| child process | runs a command | JSON lines on stdin (node to connector) and stdout (connector to node); stderr is a free-form log |
| HTTP | is given a base URL | `GET /describe` returns one `describe` message; `POST /validate` and `POST /run` take one message as the body and answer with JSON lines (`application/x-ndjson`) |

A JSON line is one JSON object in UTF-8 followed by `\n`, at most 2 MiB. Member order and whitespace inside the
line are free. Receivers MUST ignore unknown members. Over a child process one connector serves many jobs at once,
so every message after `describe` carries the job's `id`. Over HTTP each request is one job: messages still carry
`id`, and cancelling is closing the `/run` connection.

## Messages

Node to connector:

| `type` | Members | Meaning |
| --- | --- | --- |
| `describe` | none | Sent once, first. |
| `validate` | `id`, `input` | Check a buyer's input before any payment or work. |
| `run` | `id`, `input`, `meter`, `limits` | Do the job. `meter` is `{ "per": "unit:NAME" }` on an offer metered per a named unit, else `null`. `limits` is `{ "maxOutputBytes": n }`. |
| `cancel` | `id` | The buyer left, the job expired or the cap ran out. Stop; anything more for `id` is ignored. |

Connector to node:

| `type` | Members | Meaning |
| --- | --- | --- |
| `describe` | `service`, `details`, optional `delivery`, optional `meters` | Answer to `describe`. `details` is the public JSON the offer carries (at most 1 KiB, never secrets); `delivery` is `"side"`, `"tunnel"` or absent; `meters` lists the `unit:NAME` units the connector can count. |
| `valid` | `id` | The input is acceptable. |
| `piece` | `id`, `text` | Part of the output, in order. |
| `meter` | `id`, `quantity` | Adds `quantity` (a positive integer) of the run's `meter.per` unit. Sent before the piece it pays for. |
| `event` | `id`, `event` | A log object for the seller. Never prompts, output or keys. |
| `done` | `id` | The run finished. Nothing more follows for `id`. |
| `connect` | `id`, `address` | Tunnel delivery only: the node dials TCP `address` (`"host:port"`) and carries the tunnel's bytes there. Ends the run like `done`. |
| `error` | `id`, `code`, `message` | The validate or run failed. `code` is `bad_input` (the buyer's input; no charge) or `failed`. Nothing more follows for `id`. |

Rules:

- `id` is a string of 1 to 64 characters chosen by the node, unique among the connector's open jobs.
- A `validate` gets exactly one `valid` or `error`. A `run` gets any number of `piece`, `meter` and `event`
  messages, then exactly one `done` or `error`.
- `meter` messages appear only when the run's `meter` is not `null`. A run with `meter: null` is billed by the
  offer's own terms (per job, second or period).
- The node, not the connector, enforces the buyer's cap, `maxOutputBytes`, input size and job lifetime. When the
  meter would pass the cap or the output would pass `maxOutputBytes`, the node sends `cancel` and ends the job.
- On `error` the node fails the job; a job that failed before any piece is not charged.
- A message with an unknown `type`, a missing or mistyped member, an `id` with no open job, or anything after
  `done` or `error` is a connector fault: the node fails that job and MAY stop the connector.

## Tunnel delivery

A connector that describes `delivery: "tunnel"` sells byte tunnels (the tunnel delivery mode, `net/tunnel-v1`).
The node keeps the buyer's stream, counts bytes in both directions, enforces the cap and lifetime, signs the
receipt and settles payment. The connector only decides where bytes may go and where they go:

- `validate` and `run` take `input: {"destination": "host:port"}`, the address the buyer asked for. Refusing a
  destination is `error` with `bad_input` (no charge).
- `run` always has `meter: null` and is answered with exactly one `connect` or `error`, never `piece` or `meter`.
- `connect.address` is the destination itself (a plain proxy) or any other TCP address the connector chooses,
  such as its own local listener that forwards through another seller. The node dials only that address.

```text
> {"type":"describe"}
< {"type":"describe","service":"net/tunnel-v1","details":{"allow":["example.com:443"]},"delivery":"tunnel"}
> {"type":"run","id":"t1","input":{"destination":"example.com:443"},"meter":null,"limits":{"maxOutputBytes":4096}}
< {"type":"connect","id":"t1","address":"example.com:443"}
```

## Example

Child process, one job metered per `unit:word` (`>` node to connector, `<` connector to node):

```text
> {"type":"describe"}
< {"type":"describe","service":"text/word-count-v1","details":{"maxText":2048},"meters":["unit:word"]}
> {"type":"validate","id":"j1","input":{"text":"hello big world"}}
< {"type":"valid","id":"j1"}
> {"type":"run","id":"j1","input":{"text":"hello big world"},"meter":{"per":"unit:word"},"limits":{"maxOutputBytes":4096}}
< {"type":"meter","id":"j1","quantity":3}
< {"type":"piece","id":"j1","text":"{\"words\":3}"}
< {"type":"done","id":"j1"}
```

[vectors/connector/](../vectors/connector/) has this and other transcripts, valid and invalid, and
[vectors/connector.mjs](../vectors/connector.mjs) checks a transcript against these rules.
