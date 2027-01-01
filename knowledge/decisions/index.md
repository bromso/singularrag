# Decisions

Rulings that constrain future work, with their reasons and costs.

* [Inferred types as symbols](inferred-types-as-symbols.md) - Record-like JSON and JSON Lines files get symbols of kind type and field, inferred with quickertype and placed on the lines of the JSON.
* [Per-file vocabulary stamp](per-file-vocabulary-stamp.md) - Each indexed file records the table vocabulary hash it was read with, and a code file is re-indexed when its stamp differs.
* [Tables as symbols](tables-as-symbols.md) - Database tables and columns enter the index as symbols of kind table and column, not as knowledge-graph entities.
* [The person is the user](the-person-is-the-user.md) - singularrag is judged by walks a person takes through its UI; the agent tools are frozen and tier two is not a release gate.
