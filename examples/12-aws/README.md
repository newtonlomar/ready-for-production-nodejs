# 12 — AWS and S3 presigned uploads

```mermaid
flowchart LR
  Browser -->|request upload permission| API
  API -->|short-lived presigned URL| Browser
  Browser -->|bounded upload| S3[(S3 / LocalStack)]
  S3 --> Event[Event processor]
```

The API authorizes the object key and content constraints before issuing a short-lived presigned URL; the browser uploads directly to S3. Use random server-generated keys, exact content-type and size conditions, private buckets, encryption, lifecycle policies, and least-privilege IAM roles. LocalStack is valuable for integration feedback, but validate IAM and presigning against AWS before release.

Further reading: [S3 presigned URLs](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html), [AWS IAM best practices](https://docs.aws.amazon.com/IAM/latest/UserGuide/best-practices.html), and [LocalStack](https://docs.localstack.cloud/).
