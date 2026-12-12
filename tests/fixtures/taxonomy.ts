// Synthetic reference fixture from brain-protocol 99d6410.
export const taxonomyFiles:Record<string,string>={
  "brain.json": "{\n  \"protocol\": \"brain\",\n  \"version\": \"0.1.0-draft\",\n  \"id\": \"taxonomy-example\",\n  \"title\": \"Synthetic taxonomy\",\n  \"required_features\": [\n    \"brain:taxonomy-v1\"\n  ],\n  \"objects\": [\n    \"technology\",\n    \"operations\",\n    \"storage-category\",\n    \"database-category\",\n    \"legacy-storage\",\n    \"note-a\",\n    \"note-b\",\n    \"note-c\",\n    \"note-d\",\n    \"note-e\",\n    \"library\"\n  ],\n  \"home\": [\n    \"library\"\n  ],\n  \"entry_points\": [\n    {\n      \"id\": \"classifications\",\n      \"label\": \"Classifications\",\n      \"target\": \"library\",\n      \"view\": \"grouped\"\n    }\n  ]\n}\n",
  "objects/technology/object.json": "{\n  \"id\": \"technology\",\n  \"type\": \"concept\",\n  \"title\": \"Technology\",\n  \"revision\": 1,\n  \"status\": \"active\",\n  \"created_at\": \"2026-01-01T00:00:00Z\",\n  \"updated_at\": \"2026-01-01T00:00:00Z\",\n  \"provenance\": {\n    \"assertion\": \"statement\",\n    \"review\": \"unreviewed\",\n    \"sources\": [\n      {\n        \"locator\": \"Synthetic classification example\"\n      }\n    ]\n  },\n  \"profiles\": {\n    \"brain:taxonomy\": {\n      \"version\": 1,\n      \"data\": {\n        \"kind\": \"category\"\n      }\n    }\n  }\n}\n",
  "objects/operations/object.json": "{\n  \"id\": \"operations\",\n  \"type\": \"concept\",\n  \"title\": \"Operations\",\n  \"revision\": 1,\n  \"status\": \"active\",\n  \"created_at\": \"2026-01-01T00:00:00Z\",\n  \"updated_at\": \"2026-01-01T00:00:00Z\",\n  \"provenance\": {\n    \"assertion\": \"statement\",\n    \"review\": \"unreviewed\",\n    \"sources\": [\n      {\n        \"locator\": \"Synthetic classification example\"\n      }\n    ]\n  },\n  \"profiles\": {\n    \"brain:taxonomy\": {\n      \"version\": 1,\n      \"data\": {\n        \"kind\": \"category\"\n      }\n    }\n  }\n}\n",
  "objects/storage-category/object.json": "{\n  \"id\": \"storage-category\",\n  \"type\": \"concept\",\n  \"title\": \"Storage\",\n  \"revision\": 1,\n  \"status\": \"active\",\n  \"created_at\": \"2026-01-01T00:00:00Z\",\n  \"updated_at\": \"2026-01-01T00:00:00Z\",\n  \"provenance\": {\n    \"assertion\": \"statement\",\n    \"review\": \"unreviewed\",\n    \"sources\": [\n      {\n        \"locator\": \"Synthetic classification example\"\n      }\n    ]\n  },\n  \"profiles\": {\n    \"brain:taxonomy\": {\n      \"version\": 1,\n      \"data\": {\n        \"kind\": \"category\"\n      }\n    }\n  },\n  \"relations\": [\n    {\n      \"type\": \"part_of\",\n      \"target\": \"technology\"\n    },\n    {\n      \"type\": \"part_of\",\n      \"target\": \"operations\"\n    }\n  ]\n}\n",
  "objects/database-category/object.json": "{\n  \"id\": \"database-category\",\n  \"type\": \"concept\",\n  \"title\": \"Database\",\n  \"revision\": 1,\n  \"status\": \"active\",\n  \"created_at\": \"2026-01-01T00:00:00Z\",\n  \"updated_at\": \"2026-01-01T00:00:00Z\",\n  \"provenance\": {\n    \"assertion\": \"statement\",\n    \"review\": \"unreviewed\",\n    \"sources\": [\n      {\n        \"locator\": \"Synthetic classification example\"\n      }\n    ]\n  },\n  \"profiles\": {\n    \"brain:taxonomy\": {\n      \"version\": 1,\n      \"data\": {\n        \"kind\": \"category\"\n      }\n    }\n  },\n  \"relations\": [\n    {\n      \"type\": \"part_of\",\n      \"target\": \"technology\"\n    }\n  ]\n}\n",
  "objects/legacy-storage/object.json": "{\n  \"id\": \"legacy-storage\",\n  \"type\": \"redirect\",\n  \"target\": \"storage-category\",\n  \"revision\": 2\n}\n",
  "objects/note-a/object.json": "{\n  \"id\": \"note-a\",\n  \"type\": \"record\",\n  \"title\": \"Storage note\",\n  \"revision\": 1,\n  \"status\": \"active\",\n  \"created_at\": \"2026-01-01T00:00:00Z\",\n  \"updated_at\": \"2026-01-01T00:00:00Z\",\n  \"classifications\": [\n    \"legacy-storage\",\n    \"storage-category\",\n    \"database-category\"\n  ]\n}\n",
  "objects/note-b/object.json": "{\n  \"id\": \"note-b\",\n  \"type\": \"record\",\n  \"title\": \"Database note\",\n  \"revision\": 1,\n  \"status\": \"active\",\n  \"created_at\": \"2026-01-01T00:00:00Z\",\n  \"updated_at\": \"2026-01-01T00:00:00Z\",\n  \"classifications\": [\n    \"database-category\"\n  ]\n}\n",
  "objects/note-c/object.json": "{\n  \"id\": \"note-c\",\n  \"type\": \"record\",\n  \"title\": \"Unclassified note\",\n  \"revision\": 1,\n  \"status\": \"active\",\n  \"created_at\": \"2026-01-01T00:00:00Z\",\n  \"updated_at\": \"2026-01-01T00:00:00Z\"\n}\n",
  "objects/note-d/object.json": "{\n  \"id\": \"note-d\",\n  \"type\": \"record\",\n  \"title\": \"Operations note\",\n  \"revision\": 1,\n  \"status\": \"active\",\n  \"created_at\": \"2026-01-01T00:00:00Z\",\n  \"updated_at\": \"2026-01-01T00:00:00Z\",\n  \"classifications\": [\n    \"operations\"\n  ]\n}\n",
  "objects/note-e/object.json": "{\n  \"id\": \"note-e\",\n  \"type\": \"record\",\n  \"title\": \"Archived note\",\n  \"revision\": 1,\n  \"status\": \"archived\",\n  \"created_at\": \"2026-01-01T00:00:00Z\",\n  \"updated_at\": \"2026-01-01T00:00:00Z\",\n  \"classifications\": [\n    \"storage-category\"\n  ]\n}\n",
  "objects/library/object.json": "{\n  \"id\": \"library\",\n  \"type\": \"collection\",\n  \"title\": \"Classification example\",\n  \"revision\": 1,\n  \"status\": \"active\",\n  \"created_at\": \"2026-01-01T00:00:00Z\",\n  \"updated_at\": \"2026-01-01T00:00:00Z\",\n  \"data\": {\n    \"query\": {\n      \"type\": [\n        \"record\"\n      ],\n      \"categories_any\": [\n        \"technology\",\n        \"operations\"\n      ],\n      \"include_descendants\": true\n    },\n    \"projections\": [\n      {\n        \"id\": \"by-category\",\n        \"kind\": \"objects\",\n        \"select\": [\n          \"title\",\n          \"classifications\"\n        ],\n        \"group_by\": \"category\"\n      }\n    ],\n    \"views\": [\n      {\n        \"id\": \"grouped\",\n        \"kind\": \"list\",\n        \"projection\": \"by-category\"\n      }\n    ]\n  }\n}\n"
};
export const taxonomyCases=[
  {
    "id": "multi-parent-and-overlap",
    "query": {
      "type": [
        "record"
      ],
      "categories_any": [
        "technology",
        "operations"
      ],
      "include_descendants": true
    },
    "expected": {
      "kind": "objects",
      "source": {
        "object": "library",
        "revision": 1
      },
      "matched": 3,
      "returned": 3,
      "items": [
        {
          "id": "note-a",
          "title": "Storage note",
          "classifications": [
            "database-category",
            "storage-category"
          ]
        },
        {
          "id": "note-b",
          "title": "Database note",
          "classifications": [
            "database-category"
          ]
        },
        {
          "id": "note-d",
          "title": "Operations note",
          "classifications": [
            "operations"
          ]
        }
      ],
      "stale_ids": [],
      "groups": [
        {
          "key": "database-category",
          "ids": [
            "note-a",
            "note-b"
          ]
        },
        {
          "key": "operations",
          "ids": [
            "note-d"
          ]
        },
        {
          "key": "storage-category",
          "ids": [
            "note-a"
          ]
        }
      ]
    }
  },
  {
    "id": "direct-only",
    "query": {
      "type": [
        "record"
      ],
      "categories_any": [
        "technology"
      ]
    },
    "expected": {
      "kind": "objects",
      "source": {
        "object": "library",
        "revision": 1
      },
      "matched": 0,
      "returned": 0,
      "items": [],
      "stale_ids": [],
      "groups": []
    }
  },
  {
    "id": "descendant-all",
    "query": {
      "type": [
        "record"
      ],
      "categories_all": [
        "technology",
        "operations"
      ],
      "include_descendants": true
    },
    "expected": {
      "kind": "objects",
      "source": {
        "object": "library",
        "revision": 1
      },
      "matched": 1,
      "returned": 1,
      "items": [
        {
          "id": "note-a",
          "title": "Storage note",
          "classifications": [
            "database-category",
            "storage-category"
          ]
        }
      ],
      "stale_ids": [],
      "groups": [
        {
          "key": "database-category",
          "ids": [
            "note-a"
          ]
        },
        {
          "key": "storage-category",
          "ids": [
            "note-a"
          ]
        }
      ]
    }
  },
  {
    "id": "negation-and-unclassified",
    "query": {
      "type": [
        "record"
      ],
      "categories_none": [
        "technology"
      ],
      "include_descendants": true
    },
    "expected": {
      "kind": "objects",
      "source": {
        "object": "library",
        "revision": 1
      },
      "matched": 2,
      "returned": 2,
      "items": [
        {
          "id": "note-c",
          "title": "Unclassified note",
          "classifications": []
        },
        {
          "id": "note-d",
          "title": "Operations note",
          "classifications": [
            "operations"
          ]
        }
      ],
      "stale_ids": [],
      "groups": [
        {
          "key": "operations",
          "ids": [
            "note-d"
          ]
        },
        {
          "key": null,
          "ids": [
            "note-c"
          ]
        }
      ]
    }
  },
  {
    "id": "redirect-query",
    "query": {
      "type": [
        "record"
      ],
      "categories_any": [
        "legacy-storage",
        "storage-category"
      ]
    },
    "expected": {
      "kind": "objects",
      "source": {
        "object": "library",
        "revision": 1
      },
      "matched": 1,
      "returned": 1,
      "items": [
        {
          "id": "note-a",
          "title": "Storage note",
          "classifications": [
            "database-category",
            "storage-category"
          ]
        }
      ],
      "stale_ids": [],
      "groups": [
        {
          "key": "database-category",
          "ids": [
            "note-a"
          ]
        },
        {
          "key": "storage-category",
          "ids": [
            "note-a"
          ]
        }
      ]
    }
  }
];
