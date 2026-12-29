# claude-atom-upload-20261229.zip

Split base64 package (connector rejects binary / large single files).

Restore:
```bash
cat claude-atom-upload-20261229.zip.b64.part-* | base64 -d > claude-atom-upload-20261229.zip
sha256sum claude-atom-upload-20261229.zip
# expect 1226c03692d0d7ea606825487c9c8246ac05fcf054c024792674786b5af50d2a
# size 18799242 bytes, 11 parts (00-10)
```
