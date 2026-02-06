import { XMLParser } from "fast-xml-parser";
import type {
  CalendarInfo,
  CalendarEvent,
  CreateEventParams,
} from "./types";

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  removeNSPrefix: true,
});

export class CalDavClient {
  private username: string;
  private password: string;
  private baseUrl: string;

  constructor(username: string, password: string, baseUrl: string) {
    this.username = username;
    this.password = password;
    this.baseUrl = baseUrl.replace(/\/$/, "");
  }

  private get authHeader(): string {
    return `Basic ${btoa(this.username + ":" + this.password)}`;
  }

  private async request(
    url: string,
    method: string,
    body?: string,
    headers?: Record<string, string>,
  ): Promise<string> {
    const res = await fetch(url, {
      method,
      headers: {
        Authorization: this.authHeader,
        "Content-Type": "application/xml; charset=utf-8",
        ...headers,
      },
      body,
    });
    if (!res.ok && res.status !== 207) {
      throw new Error(`CalDAV ${method} ${url} failed: ${res.status}`);
    }
    return res.text();
  }

  async getCalendars(): Promise<CalendarInfo[]> {
    // Step 1: find principal URL
    const principalBody = `<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:">
  <d:prop>
    <d:current-user-principal/>
  </d:prop>
</d:propfind>`;

    const principalXml = await this.request(
      `${this.baseUrl}/.well-known/caldav`,
      "PROPFIND",
      principalBody,
      { Depth: "0" },
    );
    const principalData = parser.parse(principalXml);
    const principalHref = extractHref(
      principalData,
      "current-user-principal",
    );

    if (!principalHref) throw new Error("Could not find principal URL");

    // Step 2: find calendar-home-set
    const homeBody = `<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
  <d:prop>
    <c:calendar-home-set/>
  </d:prop>
</d:propfind>`;

    const homeUrl = principalHref.startsWith("http")
      ? principalHref
      : `${this.baseUrl}${principalHref}`;
    const homeXml = await this.request(homeUrl, "PROPFIND", homeBody, {
      Depth: "0",
    });
    const homeData = parser.parse(homeXml);
    const calHomeHref = extractHref(homeData, "calendar-home-set");

    if (!calHomeHref) throw new Error("Could not find calendar-home-set");

    // Step 3: list calendars
    const listBody = `<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:cs="http://calendarserver.org/ns/" xmlns:ic="http://apple.com/ns/ical/">
  <d:prop>
    <d:displayname/>
    <d:resourcetype/>
    <cs:getctag/>
    <ic:calendar-color/>
  </d:prop>
</d:propfind>`;

    const calHomeUrl = calHomeHref.startsWith("http")
      ? calHomeHref
      : `${this.baseUrl}${calHomeHref}`;
    const listXml = await this.request(calHomeUrl, "PROPFIND", listBody, {
      Depth: "1",
    });
    const listData = parser.parse(listXml);

    const calendars: CalendarInfo[] = [];
    const responses = ensureArray(
      listData?.multistatus?.response ?? listData?.["multistatus"]?.response,
    );

    for (const resp of responses) {
      const props = resp?.propstat?.prop ?? resp?.propstat?.[0]?.prop;
      if (!props) continue;
      const resourceType = props.resourcetype;
      if (!resourceType?.calendar) continue;

      calendars.push({
        url: resp.href ?? "",
        displayName: props.displayname ?? "Unnamed",
        color: props["calendar-color"] ?? undefined,
        ctag: props.getctag ?? undefined,
      });
    }

    return calendars;
  }

  async getEvents(
    calendarUrl: string,
    start: Date,
    end: Date,
  ): Promise<CalendarEvent[]> {
    const startStr = toICalDate(start);
    const endStr = toICalDate(end);

    const body = `<?xml version="1.0" encoding="utf-8"?>
<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
  <d:prop>
    <d:getetag/>
    <c:calendar-data/>
  </d:prop>
  <c:filter>
    <c:comp-filter name="VCALENDAR">
      <c:comp-filter name="VEVENT">
        <c:time-range start="${startStr}" end="${endStr}"/>
      </c:comp-filter>
    </c:comp-filter>
  </c:filter>
</c:calendar-query>`;

    const url = calendarUrl.startsWith("http")
      ? calendarUrl
      : `${this.baseUrl}${calendarUrl}`;
    const xml = await this.request(url, "REPORT", body, { Depth: "1" });
    const data = parser.parse(xml);

    const events: CalendarEvent[] = [];
    const responses = ensureArray(
      data?.multistatus?.response ?? data?.["multistatus"]?.response,
    );

    for (const resp of responses) {
      const props = resp?.propstat?.prop ?? resp?.propstat?.[0]?.prop;
      const icsData = props?.["calendar-data"];
      if (!icsData || typeof icsData !== "string") continue;
      const event = parseICalEvent(icsData);
      if (event) events.push(event);
    }

    return events.sort(
      (a, b) => new Date(a.dtstart).getTime() - new Date(b.dtstart).getTime(),
    );
  }

  async createEvent(params: CreateEventParams): Promise<CalendarEvent> {
    const uid = crypto.randomUUID();
    const start = toICalDate(new Date(params.start));
    const end = toICalDate(new Date(params.end));

    const ics = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Kai//EN",
      "BEGIN:VEVENT",
      `UID:${uid}`,
      `DTSTART:${start}`,
      `DTEND:${end}`,
      `SUMMARY:${escapeICalText(params.summary)}`,
      params.description
        ? `DESCRIPTION:${escapeICalText(params.description)}`
        : "",
      params.location ? `LOCATION:${escapeICalText(params.location)}` : "",
      `DTSTAMP:${toICalDate(new Date())}`,
      "END:VEVENT",
      "END:VCALENDAR",
    ]
      .filter(Boolean)
      .join("\r\n");

    const url = params.calendarUrl.startsWith("http")
      ? params.calendarUrl
      : `${this.baseUrl}${params.calendarUrl}`;
    await this.request(`${url}${uid}.ics`, "PUT", ics, {
      "Content-Type": "text/calendar; charset=utf-8",
      "If-None-Match": "*",
    });

    return {
      uid,
      summary: params.summary,
      description: params.description,
      dtstart: params.start,
      dtend: params.end,
      location: params.location,
    };
  }
}

function toICalDate(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function escapeICalText(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
}

function parseICalEvent(ics: string): CalendarEvent | null {
  const lines = unfoldICalLines(ics);
  let inEvent = false;
  const event: Partial<CalendarEvent> = {};

  for (const line of lines) {
    if (line === "BEGIN:VEVENT") {
      inEvent = true;
      continue;
    }
    if (line === "END:VEVENT") break;
    if (!inEvent) continue;

    const colonIdx = line.indexOf(":");
    if (colonIdx === -1) continue;
    const key = line.substring(0, colonIdx).split(";")[0]!;
    const value = line.substring(colonIdx + 1);

    switch (key) {
      case "UID":
        event.uid = value;
        break;
      case "SUMMARY":
        event.summary = unescapeICalText(value);
        break;
      case "DESCRIPTION":
        event.description = unescapeICalText(value);
        break;
      case "DTSTART":
        event.dtstart = parseICalDateTime(value);
        break;
      case "DTEND":
        event.dtend = parseICalDateTime(value);
        break;
      case "LOCATION":
        event.location = unescapeICalText(value);
        break;
      case "RRULE":
        event.rrule = value;
        break;
    }
  }

  if (!event.uid || !event.summary) return null;
  return event as CalendarEvent;
}

function unfoldICalLines(ics: string): string[] {
  return ics.replace(/\r\n[ \t]/g, "").split(/\r?\n/);
}

function unescapeICalText(text: string): string {
  return text
    .replace(/\\n/g, "\n")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\");
}

function parseICalDateTime(value: string): string {
  // Handle YYYYMMDDTHHMMSSZ or YYYYMMDD
  const clean = value.replace(/[^0-9TZ]/g, "");
  if (clean.length === 8) {
    return `${clean.slice(0, 4)}-${clean.slice(4, 6)}-${clean.slice(6, 8)}`;
  }
  const match = clean.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z?$/);
  if (match) {
    return `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}Z`;
  }
  return value;
}

function extractHref(data: unknown, propName: string): string | null {
  const walk = (obj: unknown): string | null => {
    if (obj == null || typeof obj !== "object") return null;
    const record = obj as Record<string, unknown>;
    if (propName in record) {
      const prop = record[propName] as Record<string, unknown>;
      if (prop?.href) return prop.href as string;
      if (typeof prop === "string") return prop;
    }
    for (const val of Object.values(record)) {
      const found = walk(val);
      if (found) return found;
    }
    return null;
  };
  return walk(data);
}

function ensureArray<T>(val: T | T[] | undefined | null): T[] {
  if (val == null) return [];
  return Array.isArray(val) ? val : [val];
}
