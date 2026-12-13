import asyncio
from telethon import TelegramClient
from telethon.errors import FloodWaitError, PhoneNumberInvalidError, ApiIdInvalidError

api_id = 32153132
api_hash = 'd33c8f505b9390e2bd97ddb94493642a'
phone_number = '+201002406273'

group_username = '@qureofix'
output_file = 'members_ids.txt'


async def main():
    client = TelegramClient('tg_session', api_id, api_hash)
    await client.connect()

    try:
        if not await client.is_user_authorized():
            sent = await client.send_code_request(phone_number)
            print('نوع إرسال الكود:', type(sent.type).__name__)
            code = input('اكتب الكود الذي وصلك: ').strip()
            await client.sign_in(phone_number, code)

        entity = await client.get_entity(group_username)
        participants = await client.get_participants(entity, aggressive=False)
        ids = [str(user.id) for user in participants if user and user.id]

        with open(output_file, 'w', encoding='utf-8') as f:
            for uid in ids:
                f.write(uid + '\n')

        print(f'تم سحب {len(ids)} عضو وحفظهم في {output_file}')
    except PhoneNumberInvalidError:
        print('خطأ: صيغة رقم الهاتف غير صحيحة.')
    except ApiIdInvalidError:
        print('خطأ: api_id أو api_hash غير صحيحين.')
    except FloodWaitError as e:
        print(f'حظر مؤقت من تليجرام: انتظر {e.seconds} ثانية ثم أعد المحاولة.')
    finally:
        await client.disconnect()


if __name__ == '__main__':
    asyncio.run(main())
