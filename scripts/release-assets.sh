#!/usr/bin/env bash
# Adds files to a GitHub Release, or downloads one of its files, by the release's id
# (.github/workflows/release.yml). Never by its tag: a draft has no address of its own,
# and looking one up by its tag can miss it, so a job that missed it made a draft of its
# own and a release's files ended up spread across several drafts.
#
#   release-assets.sh upload ID FILE...       a file of the same name is replaced
#   release-assets.sh download ID NAME FILE
#
#   GH_TOKEN  a token that may write the repository's contents
#   GH_REPO   owner/name
set -euo pipefail

: "${GH_TOKEN:?a token that may write to the repository}"
: "${GH_REPO:?the repository, owner/name}"

# The id of the release's file with this name, or nothing.
asset_id() {
  gh api --paginate "repos/${GH_REPO}/releases/$1/assets" \
    --jq ".[] | select(.name == \"$2\") | .id"
}

command="${1:-}"
release="${2:-}"
[ -n "$release" ] || {
  echo "usage: $0 upload ID FILE... | download ID NAME FILE" >&2
  exit 2
}
shift 2

case "$command" in
  upload)
    for file in "$@"; do
      name="$(basename "$file")"
      # A job run again replaces the file it added the first time.
      for id in $(asset_id "$release" "$name"); do
        gh api --method DELETE "repos/${GH_REPO}/releases/assets/${id}"
      done
      curl --fail-with-body --silent --show-error --retry 3 \
        -H "Authorization: Bearer ${GH_TOKEN}" \
        -H "Accept: application/vnd.github+json" \
        -H "Content-Type: application/octet-stream" \
        --data-binary "@${file}" \
        "https://uploads.github.com/repos/${GH_REPO}/releases/${release}/assets?name=${name}" \
        > /dev/null
      echo "uploaded ${name}"
    done
    ;;
  download)
    [ $# -eq 2 ] || {
      echo "usage: $0 download ID NAME FILE" >&2
      exit 2
    }
    id="$(asset_id "$release" "$1")"
    [ -n "$id" ] || {
      echo "release ${release} has no file named $1" >&2
      exit 1
    }
    gh api -H "Accept: application/octet-stream" "repos/${GH_REPO}/releases/assets/${id}" > "$2"
    ;;
  *)
    echo "usage: $0 upload ID FILE... | download ID NAME FILE" >&2
    exit 2
    ;;
esac
