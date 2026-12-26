# Calendar

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](https://opensource.org/licenses/MIT)
[![Open Source Love svg1](https://badges.frapsoft.com/os/v1/open-source.svg?v=103)](https://github.com/wajeht/calendar)

A web-based calendar application with multiple calendar source support via iCal/WebCal URLs.

# How It Works

```mermaid
flowchart TD
    add["📝 Add a calendar<br/>name, color, iCal URL"] --> fetch["⚡ Fetch in the background<br/>and parse with ICAL.js"]
    fetch --> database
    subgraph database["🗄️ Database"]
        direction LR
        raw["Raw iCal data"] ~~~ processed["Processed events<br/>all parsed"]
        processed ~~~ public["Public events<br/>based on visibility"]
        public ~~~ private["Private events<br/>full details"]
    end
    database --> visit{"👤 Who visits?"}
    visit -->|"🌍 Public"| visible{"visible_to_public"}
    visit -->|"🔒 Signed in"| full["Always full details<br/>titles, descriptions, attendee emails,<br/>meeting links, metadata"]
    visible -->|false| hidden["Calendar hidden"]
    visible -->|true| details{"show_details_to_public"}
    details -->|false| blocks["Time blocks only"]
    details -->|true| shown["Full details shown"]
```

## Docs

- See [DEVELOPMENT](./docs/development.md) for `development` guide.
- See [CONTRIBUTION](./docs/contribution.md) for `contribution` guide.

## License

Distributed under the MIT License © [wajeht](https://github.com/wajeht). See [LICENSE](./LICENSE) for more information.
