import { Kafka } from 'kafkajs';
const k = new Kafka({ clientId: 'admin', brokers: ['localhost:19092'] });
const admin = k.admin();
await admin.connect();
await admin.createTopics({ topics: [{ topic: 'werone.events', numPartitions: 1 }] });
const topics = await admin.listTopics();
console.log('topics:', topics);
await admin.disconnect();