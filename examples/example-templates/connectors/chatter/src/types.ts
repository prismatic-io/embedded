export interface Channel {
  id: string;
  name: string;
  isPrivate: boolean;
}

export interface Message {
  id: string;
  channel: string;
  ts: string;
  text: string;
}
