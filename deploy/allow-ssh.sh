#!/bin/bash
# Lets the address you are on now reach the server over SSH, and nobody else: moves the port 22
# rule of the server's security group to your current public address. Run from your own machine
# when SSH times out because your address changed. push.sh runs it first.
#
#   deploy/allow-ssh.sh 203.0.113.7
set -euo pipefail
IP=${1:?Give the server address}
REGION=${AWS_REGION:-${AWS_DEFAULT_REGION:-$(aws configure get region 2>/dev/null || true)}}
find_group() { aws ec2 describe-instances --region "$1" --filters "Name=ip-address,Values=$IP" --query 'Reservations[0].Instances[0].SecurityGroups[0].GroupId' --output text 2>/dev/null; }
sg=$( [ -n "$REGION" ] && find_group "$REGION" || echo None )
if [ "$sg" = None ] || [ -z "$sg" ]; then
  for r in us-west-1 us-west-2 us-east-1 us-east-2; do sg=$(find_group "$r"); [ "$sg" != None ] && [ -n "$sg" ] && { REGION=$r; break; }; done
fi
[ "$sg" != None ] && [ -n "$sg" ] || { echo "No instance with the address $IP in this AWS account." >&2; exit 1; }
me=$(curl -fsS --max-time 10 https://checkip.amazonaws.com)/32
have=$(aws ec2 describe-security-groups --region "$REGION" --group-ids "$sg" --query 'SecurityGroups[0].IpPermissions[?FromPort==`22`].IpRanges[].CidrIp' --output text)
case " $have " in *" $me "*) exit 0 ;; esac
aws ec2 authorize-security-group-ingress --region "$REGION" --group-id "$sg" --protocol tcp --port 22 --cidr "$me" >/dev/null
for old in $have; do aws ec2 revoke-security-group-ingress --region "$REGION" --group-id "$sg" --protocol tcp --port 22 --cidr "$old" >/dev/null; done
echo "SSH to $IP now allowed from ${me%/32} only."
sleep 3
