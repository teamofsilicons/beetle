#!/bin/sh
# Complete permitted directory: https://docs.iam.teamofsilicons.com/cli/
# Preserve IAM context/flags; use the interpreter's organization as a default.
if [ -z "${SILICON_IAM_ORG:-}" ] && [ -n "${SILICON_ORG:-}" ]; then
    export SILICON_IAM_ORG="$SILICON_ORG"
fi
exec iam "$@" --json member details
