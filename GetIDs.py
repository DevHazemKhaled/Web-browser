import asyncio
from telethon import TelegramClient

api_id = 123456
api_hash = 'your_api_hash_here'
phone_number = '+201234567890'

group_username = 'https://t.me/YourGroupLink'
output_file = 'members_ids.txt'


async def main():
    client = TelegramClient('tg_session', api_id, api_hash)
    await client.start(phone=phone_number)

    entity = await client.get_entity(group_username)
    participants = await client.get_participants(entity, aggressive=False)

    ids = [str(user.id) for user in participants if user and user.id]

    with open(output_file, 'w', encoding='utf-8') as f:
        for uid in ids:
            f.write(uid + '\n')

    print(f'تم سحب {len(ids)} عضو وحفظهم في {output_file}')
    await client.disconnect()


if __name__ == '__main__':
    asyncio.run(main())
