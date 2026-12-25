# Apply order

Each folder is its own Terraform root with its own state.
Apply them in this order, one folder at a time: run `plan`, review it, then apply.

1. `shared` (4 resources). Needs: nothing.
2. `website` (6 resources). Needs: nothing.
3. `billing` (5 resources). Needs: shared.
